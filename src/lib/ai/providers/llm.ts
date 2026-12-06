import { getProviderConfig } from '@/lib/ai/config';
import { getBudgetStatus, logApiUsage } from '@/lib/ai/budget';
import type { LlmJsonRequest, LlmJsonResponse } from './types';

export function extractGeminiResponseText(
  parts?: Array<{ text?: string; thought?: boolean }>
): string {
  if (!Array.isArray(parts) || parts.length === 0) return '';
  const visible = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text || '')
    .join('')
    .trim();
  if (visible) return visible;
  return parts
    .map((p) => p.text || '')
    .join('')
    .trim();
}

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
        await new Promise((r) => setTimeout(r, 600 * attempt));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600 * attempt));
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
      const url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
      const isGemini4Or3 = /gemini-[34]/i.test(cfg.model);
      const generationConfig: Record<string, unknown> = {
        temperature: req.temperature ?? 0.5,
        // Gemini 3/4 thinking models share maxOutputTokens between thoughts and final JSON;
        // ensure ample headroom so structured JSON is never truncated mid-stream.
        maxOutputTokens: Math.max(req.maxTokens ?? 4096, 8192),
        responseMimeType: 'application/json',
      };
      if (isGemini4Or3) {
        generationConfig.thinkingConfig = { thinkingLevel: 'LOW' };
      }
      const res = await fetchWithRetry(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
          generationConfig,
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const isGeoBlocked = /location is not supported/i.test(errBody);
        return {
          ok: false,
          code: 'provider_error',
          messageZh: isGeoBlocked
            ? 'Gemini API 拒絕目前伺服器所在地區（常見於 Render 歐洲/部分非美國機房）。請將 Render 服務改建立於「Oregon (US West)」美國區域即可正常使用 Gemini 4。'
            : `Gemini API 回傳錯誤 (${res.status})：${errBody.slice(0, 180)}`,
        };
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          finishReason?: string;
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          thoughtsTokenCount?: number;
        };
      };
      const candidate = json.candidates?.[0];
      rawContent = extractGeminiResponseText(candidate?.content?.parts);
      if (!rawContent) {
        return {
          ok: false,
          code: 'provider_error',
          messageZh: `Gemini 回傳內容為空（狀態：${candidate?.finishReason || 'UNKNOWN'}），請再試一次。`,
        };
      }
      inputTokens = json.usageMetadata?.promptTokenCount || Math.ceil((req.systemPrompt.length + req.userPrompt.length) / 3);
      outputTokens =
        (json.usageMetadata?.candidatesTokenCount || 0) +
          (json.usageMetadata?.thoughtsTokenCount || 0) ||
        Math.ceil(rawContent.length / 3);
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
      model: cfg.model,
      inputUnits: inputTokens,
      outputUnits: outputTokens,
      cacheHit: false,
    });

    const parsedJson = JSON.parse(extractJsonText(rawContent));
    const validated = req.schema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        ok: false,
        code: 'validation_error',
        messageZh: `AI 回傳結構未通過 Schema 驗證：${validated.error.issues[0]?.message || '格式錯誤'}`,
      };
    }

    return {
      ok: true,
      data: validated.data,
      provider: cfg.provider,
      model: cfg.model,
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
