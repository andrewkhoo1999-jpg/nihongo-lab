import { getProviderConfig } from '@/lib/ai/config';
import { getBudgetStatus, logApiUsage } from '@/lib/ai/budget';
import type { LlmJsonRequest, LlmJsonResponse } from './types';

// Remember temporarily congested/slow Gemini models for 3 minutes so subsequent
// speaking turns immediately use the fast healthy model instead of stalling again.
const modelCooldownUntil = new Map<string, number>();
const modelsRejectingThinkingBudget = new Set<string>();
const COOLDOWN_MS = 3 * 60 * 1000;

export function resetModelCooldownsForTesting(): void {
  modelCooldownUntil.clear();
  modelsRejectingThinkingBudget.clear();
}

function orderCandidatesByHealth(models: string[]): string[] {
  const now = Date.now();
  const healthy: string[] = [];
  const cooling: string[] = [];
  for (const m of models) {
    const until = modelCooldownUntil.get(m) || 0;
    if (until > now) cooling.push(m);
    else healthy.push(m);
  }
  return [...healthy, ...cooling];
}

function markModelCongested(model: string): void {
  modelCooldownUntil.set(model, Date.now() + COOLDOWN_MS);
}

function extractJsonText(raw: string): string {
  // Strip <think>...</think> reasoning blocks emitted by Qwen / reasoning models
  const trimmed = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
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

/**
 * Recursively strips `null` properties from AI JSON objects and `null` elements from arrays
 * so Zod `.optional()` and `.default(...)` handle Gemini's frequent explicit `null` outputs
 * without throwing "Expected string/array, received null".
 */
export function stripNullValues(input: unknown): unknown {
  if (Array.isArray(input)) {
    return input.filter((v) => v !== null && v !== undefined).map(stripNullValues);
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v === null || v === undefined) continue;
      out[k] = stripNullValues(v);
    }
    return out;
  }
  return input;
}

function tryParseJsonLoose(raw: string): { ok: true; value: unknown } | { ok: false } {
  const extracted = extractJsonText(raw);
  try {
    return { ok: true, value: stripNullValues(JSON.parse(extracted)) };
  } catch {
    const cleaned = extracted.replace(/,\s*([}\]])/g, '$1');
    try {
      return { ok: true, value: stripNullValues(JSON.parse(cleaned)) };
    } catch {
      return { ok: false };
    }
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxAttempts = 2,
  timeoutMs = 20_000
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchWithTimeout(url, init, timeoutMs);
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
  throw lastError instanceof Error ? lastError : new Error('Request timed out or failed');
}

export async function generateStructuredJson<T>(
  req: LlmJsonRequest<T>
): Promise<LlmJsonResponse<T>> {
  const fullCfg = getProviderConfig();
  const cfg = fullCfg.llm;
  const backupCfg = fullCfg.backupLlm;
  if ((!cfg.configured || cfg.provider === 'none') && !backupCfg.configured) {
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

  const perAttemptTimeoutMs = req.timeoutMs ?? (req.fastMode ? 18_000 : 35_000);

  const backupTrace: string[] = [];

  async function tryOpenAiCompatibleBackup(): Promise<LlmJsonResponse<T> | null> {
    if (!backupCfg.configured) return null;
    const base = backupCfg.baseUrl.replace(/\/$/, '');
    const candidates = orderCandidatesByHealth([backupCfg.model, ...backupCfg.fallbackModels]);
    for (const modelName of candidates) {
      try {
        const isQwen = /qwen/i.test(modelName);
        const isGptOss = /gpt-oss/i.test(modelName);
        // Reasoning models on Groq need reasoning_effort tuned + generous max_tokens so thinking never truncates JSON!
        const safeMaxTokens = isGptOss
          ? Math.max(req.maxTokens ?? 1800, req.fastMode ? 1800 : 5400)
          : Math.max(req.maxTokens ?? 1800, req.fastMode ? 900 : 4800);

        const makeRequest = (opts: { withJsonFormat: boolean; withReasoningEffort: boolean }) =>
          fetchWithTimeout(
            `${base}/chat/completions`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${backupCfg.apiKey}`,
              },
              body: JSON.stringify({
                model: modelName,
                temperature: req.temperature ?? 0.5,
                max_tokens: safeMaxTokens,
                ...(opts.withJsonFormat ? { response_format: { type: 'json_object' } } : {}),
                ...(opts.withReasoningEffort && isQwen ? { reasoning_effort: 'none' } : {}),
                ...(opts.withReasoningEffort && isGptOss ? { reasoning_effort: 'low' } : {}),
                messages: [
                  {
                    role: 'system',
                    content: `${req.systemPrompt}\n\nIMPORTANT: Output ONLY a single valid JSON object (no markdown, no explanation, no <think> tags).`,
                  },
                  { role: 'user', content: req.userPrompt },
                ],
              }),
            },
            req.fastMode ? 14_000 : 28_000
          );

        let res = await makeRequest({ withJsonFormat: true, withReasoningEffort: true });
        if (res.status === 400) {
          const err400 = await res.text().catch(() => '');
          if (/reasoning_effort|json|response_format/i.test(err400)) {
            res = await makeRequest({
              withJsonFormat: !/json|response_format/i.test(err400),
              withReasoningEffort: !/reasoning_effort/i.test(err400),
            });
          } else {
            backupTrace.push(`backup:${modelName}:400`);
            continue;
          }
        }

        if (!res.ok) {
          backupTrace.push(`backup:${modelName}:${res.status}`);
          if (res.status === 401 || res.status === 403) {
            break;
          }
          if (res.status === 429 || res.status >= 500 || res.status === 404) {
            markModelCongested(modelName);
          }
          continue;
        }

        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        const raw = json.choices?.[0]?.message?.content || '';
        const inTok =
          json.usage?.prompt_tokens || Math.ceil((req.systemPrompt.length + req.userPrompt.length) / 3);
        const outTok = json.usage?.completion_tokens || Math.ceil(raw.length / 3);
        logApiUsage({
          service: 'llm',
          provider: 'backup_groq',
          model: modelName,
          inputUnits: inTok,
          outputUnits: outTok,
          cacheHit: false,
        });

        const parsed = tryParseJsonLoose(raw);
        if (!parsed.ok) {
          backupTrace.push(`backup:${modelName}:non_json`);
          continue;
        }
        const validated = req.schema.safeParse(parsed.value);
        if (!validated.success) {
          const firstPath = validated.error.issues[0]?.path?.join('.') || 'root';
          backupTrace.push(`backup:${modelName}:schema(${firstPath})`);
          continue;
        }

        return {
          ok: true,
          data: validated.data,
          provider: 'backup_groq',
          model: modelName,
          inputTokens: inTok,
          outputTokens: outTok,
        };
      } catch {
        backupTrace.push(`backup:${modelName}:timeout`);
        markModelCongested(modelName);
        continue;
      }
    }
    return null;
  }

  // If primary isn't configured at all, use backup directly
  if (!cfg.configured || cfg.provider === 'none') {
    const backupRes = await tryOpenAiCompatibleBackup();
    if (backupRes) return backupRes;
    return {
      ok: false,
      code: 'provider_error',
      messageZh: '備援 LLM 服務暫時無法連線，請稍後重試。',
    };
  }

  try {
    let rawContent = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let activeModel = cfg.model;

    if (cfg.provider === 'openai' || cfg.provider === 'openai_compatible') {
      const base = (cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
      const res = await fetchWithRetry(
        `${base}/chat/completions`,
        {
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
        },
        2,
        perAttemptTimeoutMs
      );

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

      interface GeminiApiResponse {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      }

      const rawCandidates = [cfg.model, ...cfg.fallbackModels];
      // If a fast cross-provider backup (Groq) is configured AND all Gemini models are currently
      // cooling down from a Google 503 outage, skip waiting on Google and answer in <1s via backup!
      const nowMs = Date.now();
      const healthyGemini = rawCandidates.filter((m) => (modelCooldownUntil.get(m) || 0) <= nowMs);
      if (backupCfg.configured && healthyGemini.length === 0) {
        const fastBackup = await tryOpenAiCompatibleBackup();
        if (fastBackup) return fastBackup;
      }

      // When cross-provider backup is available, try at most 2 Gemini models (bounded 11s in fastMode)
      // before seamlessly failing over to Groq so the learner never waits 40+ seconds during a Google outage.
      const orderedGemini = orderCandidatesByHealth(rawCandidates);
      const candidateModels = backupCfg.configured ? orderedGemini.slice(0, 2) : orderedGemini;
      const geminiTimeoutMs =
        backupCfg.configured && req.fastMode ? Math.min(perAttemptTimeoutMs, 11_000) : perAttemptTimeoutMs;

      let succeededJson: GeminiApiResponse | null = null;
      let lastStatus = 0;
      let lastErrBody = '';
      const attemptTrace: string[] = [];

      const strictSystemPrompt = `${req.systemPrompt}\n\nIMPORTANT: Return ONLY a single valid JSON object. Do NOT output plain text, greetings, or markdown outside the JSON object.`;

      for (const candidate of candidateModels) {
        const url = `${base}/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        const useMinimalThinking = Boolean(req.fastMode) && !modelsRejectingThinkingBudget.has(candidate);
        const isModernGemini = /gemini-[34]|gemini-flash-latest/i.test(candidate);

        const buildBody = (includeThinkingOpt: boolean) => {
          const thinkingConfig = includeThinkingOpt
            ? isModernGemini
              ? { thinkingLevel: 'minimal' }
              : { thinkingBudget: 0 }
            : undefined;
          return JSON.stringify({
            systemInstruction: { parts: [{ text: strictSystemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
            generationConfig: {
              temperature: req.temperature ?? 0.5,
              maxOutputTokens: req.maxTokens ?? 1800,
              responseMimeType: 'application/json',
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          });
        };

        let res: Response;
        try {
          res = await fetchWithTimeout(
            url,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: buildBody(useMinimalThinking),
            },
            geminiTimeoutMs
          );

          // If this model rejects thinkingLevel/thinkingBudget, immediately retry cleanly without it
          if (res.status === 400 && useMinimalThinking) {
            const errCheck = await res.text().catch(() => '');
            if (/thinking/i.test(errCheck)) {
              modelsRejectingThinkingBudget.add(candidate);
              res = await fetchWithTimeout(
                url,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: buildBody(false),
                },
                geminiTimeoutMs
              );
            } else {
              lastStatus = 400;
              lastErrBody = errCheck;
              attemptTrace.push(`${candidate}:400`);
              if (/location is not supported|API key not valid/i.test(lastErrBody)) break;
              continue;
            }
          }
        } catch (err) {
          markModelCongested(candidate);
          lastStatus = 504;
          lastErrBody = err instanceof Error ? err.message : 'timeout';
          attemptTrace.push(`${candidate}:timeout`);
          continue;
        }

        if (res.ok) {
          const parsedCandidate = (await res.json()) as GeminiApiResponse;
          const candidateText = parsedCandidate.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const loose = tryParseJsonLoose(candidateText);
          const passesSchema = loose.ok && req.schema.safeParse(loose.value).success;
          if (passesSchema || candidate === candidateModels[candidateModels.length - 1]) {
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
        attemptTrace.push(`${candidate}:${lastStatus}`);

        if (/location is not supported|API key not valid/i.test(lastErrBody)) {
          break;
        }

        if (lastStatus === 503 || lastStatus === 429 || lastStatus >= 500 || lastStatus === 404) {
          markModelCongested(candidate);
          continue;
        }
        break;
      }

      if (!succeededJson) {
        // Seamless cross-provider failover (e.g. Groq Free Tier) when Google Gemini is down!
        if (backupCfg.configured) {
          const backupRes = await tryOpenAiCompatibleBackup();
          if (backupRes) return backupRes;
        }

        const isGeoBlocked = /location is not supported/i.test(lastErrBody);
        const isHighDemand =
          lastStatus === 503 ||
          lastStatus === 504 ||
          lastStatus === 429 ||
          /high demand|UNAVAILABLE|RESOURCE_EXHAUSTED|abort|timeout/i.test(lastErrBody);
        const fullTrace = [...attemptTrace, ...backupTrace].join(', ');
        const hasBackup401 = backupTrace.some((t) => t.endsWith(':401') || t.endsWith(':403'));
        return {
          ok: false,
          code: 'provider_error',
          messageZh: isGeoBlocked
            ? 'Gemini API 拒絕目前伺服器所在地區（常見於 Render 歐洲/部分非美國機房）。請將 Render 服務改建立於「Oregon (US West)」美國區域即可正常使用 Gemini 4。'
            : hasBackup401
              ? `Google Gemini 塞車且備援 Groq 金鑰驗證失敗（401；嘗試紀錄：${fullTrace}）。請確認 Render 的 BACKUP_LLM_API_KEY 是完整的「gsk_」開頭金鑰（沒有漏字或 ...）。`
              : isHighDemand
                ? `Google Gemini 免費層全線壅塞（嘗試紀錄：${fullTrace}）。${backupCfg.configured ? '備援模型亦暫時失敗，請見嘗試紀錄。' : '建議在 Render 填入免費 Groq 備援金鑰 BACKUP_LLM_API_KEY。'}`
                : `Gemini API 回傳錯誤 (${lastStatus}；${fullTrace})：${lastErrBody.slice(0, 180)}`,
        };
      }

      rawContent = succeededJson.candidates?.[0]?.content?.parts?.[0]?.text || '';
      inputTokens =
        succeededJson.usageMetadata?.promptTokenCount ||
        Math.ceil((req.systemPrompt.length + req.userPrompt.length) / 3);
      outputTokens =
        succeededJson.usageMetadata?.candidatesTokenCount || Math.ceil(rawContent.length / 3);
    } else if (cfg.provider === 'anthropic') {
      const base = (cfg.baseUrl || 'https://api.anthropic.com/v1').replace(/\/$/, '');
      const res = await fetchWithRetry(
        `${base}/messages`,
        {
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
        },
        2,
        perAttemptTimeoutMs
      );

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
      if (backupCfg.configured) {
        const backupRes = await tryOpenAiCompatibleBackup();
        if (backupRes) return backupRes;
      }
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
      if (backupCfg.configured) {
        const backupRes = await tryOpenAiCompatibleBackup();
        if (backupRes) return backupRes;
      }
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
