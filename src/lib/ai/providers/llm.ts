import { getProviderConfig } from '@/lib/ai/config';
import { getBudgetStatus, logApiUsage } from '@/lib/ai/budget';
import type { LlmJsonRequest, LlmJsonResponse } from './types';

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function tryParseJsonLoose(raw: string): { ok: true; value: unknown } | { ok: false } {
  const extracted = extractJsonText(raw);
  try {
    return { ok: true, value: JSON.parse(extracted) };
  } catch {
    // Attempt minor cleanup of trailing commas before } or ]
    const cleaned = extracted.replace(/,\s*([}\]])/g, '$1');
    try {
      return { ok: true, value: JSON.parse(cleaned) };
    } catch {
      return { ok: false };
    }
  }
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxAttempts = 2
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, init);
      if (res.ok || (res.status < 500 && res.status !== 429)) {
        return res;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 900 * attempt));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 900 * attempt));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Network request failed');
}

export async function generateStructuredJson<T>(
  req: LlmJsonRequest<T>
): Promise<LlmJsonResponse<T>> {
  const cfg = getProviderConfig().llm;
  if (!cfg.configured || cfg.provider === 'none') {
    return {
      ok: false,
      code: 'unconfigured',
      messageZh: '尚未設定 LLM_API_KEY，無法呼叫即時 AI 服務。系統將使用內建教材或安全停用動態 AI 回覆。',
    };
  }

  const budget = getBudgetStatus();
  if (budget.exceeded) {
    return {
      ok: false,
      code: 'budget_exceeded',
      messageZh:
        budget.warningMessageZh ||
        '已達估算 API 費用上限，已暫停新的付費 AI 請求。',
    };
  }

  try {
    let rawContent = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let activeModel = cfg.model;

    if (cfg.provider === 'openai' || cfg.provider === 'openai_compatible') {
      const base = (cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
      const res = await fetchWithRetry(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model,
          temperature: req.temperature ?? 0.5,
          max_tokens: req.maxTokens ?? 1800,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: req.systemPrompt },
            { role: 'user', content: req.userPrompt },
          ],
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          code: 'provider_error',
          messageZh: `LLM 服務回傳錯誤 (${res.status})：${errBody.slice(0, 180)}`,
        };
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      rawContent = json.choices?.[0]?.message?.content || '';
      inputTokens = json.usage?.prompt_tokens || Math.ceil((req.systemPrompt.length + req.userPrompt.length) / 3);
      outputTokens = json.usage?.completion_tokens || Math.ceil(rawContent.length / 3);
    } else if (cfg.provider === 'gemini') {
      const base = (
        cfg.baseUrl || 'https://generativelanguage.googleapis.com/v1beta'
      ).replace(/\/$/, '');

      // Try primary Gemini model first; on transient 503/429/404 automatically fail over to free fallback models
      interface GeminiApiResponse {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      }
      const candidateModels = [cfg.model, ...cfg.fallbackModels];
      let succeededJson: GeminiApiResponse | null = null;
      let lastStatus = 0;
      let lastErrBody = '';

      const strictSystemPrompt = `${req.systemPrompt}\n\nIMPORTANT: Return ONLY a single valid JSON object. Do NOT output plain text, greetings, or markdown outside the JSON object.`;

      for (const candidate of candidateModels) {
        const url = `${base}/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        const res = await fetchWithRetry(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: strictSystemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
              generationConfig: {
                temperature: req.temperature ?? 0.5,
                maxOutputTokens: req.maxTokens ?? 1800,
                responseMimeType: 'application/json',
              },
            }),
          },
          2
        );

        if (res.ok) {
          const parsedCandidate = (await res.json()) as GeminiApiResponse;
          const candidateText = parsedCandidate.candidates?.[0]?.content?.parts?.[0]?.text || '';
          // If this model returned plain text instead of JSON and we have another fallback model,
          // keep it as last resort but try the next model once to get clean structured JSON.
          if (tryParseJsonLoose(candidateText).ok || candidate === candidateModels[candidateModels.length - 1]) {
            succeededJson = parsedCandidate;
            activeModel = candidate;
            break;
          }
          if (!succeededJson) {
            succeededJson = parsedCandidate;
            activeModel = candidate;
          }
          continue;
        }

        lastStatus = res.status;
        lastErrBody = await res.text().catch(() => '');

        // Geo-blocked or invalid API key will fail on all models; stop immediately
        if (/location is not supported|API key not valid/i.test(lastErrBody)) {
          break;
        }
        // Fail over only on high-demand 503, rate-limit 429, transient 5xx, or retired model 404
        if (lastStatus !== 503 && lastStatus !== 429 && lastStatus !== 404 && lastStatus < 500) {
          break;
        }
      }

      if (!succeededJson) {
        const isGeoBlocked = /location is not supported/i.test(lastErrBody);
        const isHighDemand = lastStatus === 503 || lastStatus === 429 || /high demand|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(lastErrBody);
        return {
          ok: false,
          code: 'provider_error',
          messageZh: isGeoBlocked
            ? 'Gemini API 拒絕目前伺服器所在地區（常見於 Render 歐洲/部分非美國機房）。請將 Render 服務改建立於「Oregon (US West)」美國區域即可正常使用 Gemini 4。'
            : isHighDemand
              ? `Google Gemini 伺服器目前尖峰壅塞（已自動嘗試 ${candidateModels.join(' → ')} 仍忙碌中，HTTP ${lastStatus}），通常幾十秒後會恢復，請稍等片刻再按一次送出。`
              : `Gemini API 回傳錯誤 (${lastStatus})：${lastErrBody.slice(0, 180)}`,
        };
      }

      rawContent = succeededJson.candidates?.[0]?.content?.parts?.[0]?.text || '';
      inputTokens = succeededJson.usageMetadata?.promptTokenCount || Math.ceil((req.systemPrompt.length + req.userPrompt.length) / 3);
      outputTokens = succeededJson.usageMetadata?.candidatesTokenCount || Math.ceil(rawContent.length / 3);
    } else if (cfg.provider === 'anthropic') {
      const base = (cfg.baseUrl || 'https://api.anthropic.com/v1').replace(/\/$/, '');
      const res = await fetchWithRetry(`${base}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: req.maxTokens ?? 1800,
          temperature: req.temperature ?? 0.5,
          system: `${req.systemPrompt}\nReturn ONLY valid JSON without markdown fences.`,
          messages: [{ role: 'user', content: req.userPrompt }],
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          code: 'provider_error',
          messageZh: `Anthropic API 回傳錯誤 (${res.status})：${errBody.slice(0, 180)}`,
        };
      }

      const json = (await res.json()) as {
        content?: Array<{ text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      rawContent = json.content?.[0]?.text || '';
      inputTokens = json.usage?.input_tokens || Math.ceil((req.systemPrompt.length + req.userPrompt.length) / 3);
      outputTokens = json.usage?.output_tokens || Math.ceil(rawContent.length / 3);
    }

    logApiUsage({
      service: 'llm',
      provider: cfg.provider,
      model: activeModel,
      inputUnits: inputTokens,
      outputUnits: outputTokens,
      cacheHit: false,
    });

    const parsedAttempt = tryParseJsonLoose(rawContent);
    if (!parsedAttempt.ok) {
      return {
        ok: false,
        code: 'validation_error',
        messageZh: 'AI 此次未回傳標準 JSON 格式，請重試一次。',
        rawText: rawContent.trim(),
        provider: cfg.provider,
        model: activeModel,
      };
    }

    const validated = req.schema.safeParse(parsedAttempt.value);
    if (!validated.success) {
      return {
        ok: false,
        code: 'validation_error',
        messageZh: `AI 回傳結構未通過 Schema 驗證：${validated.error.issues[0]?.message || '格式錯誤'}`,
        rawText: rawContent.trim(),
        provider: cfg.provider,
        model: activeModel,
      };
    }

    return {
      ok: true,
      data: validated.data,
      provider: cfg.provider,
      model: activeModel,
      inputTokens,
      outputTokens,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'provider_error',
      messageZh: `呼叫 LLM 發生異常：${err instanceof Error ? err.message : '未知錯誤'}`,
    };
  }
}
