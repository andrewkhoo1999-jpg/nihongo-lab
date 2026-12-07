import { getProviderConfig } from '@/lib/ai/config';
import { getBudgetStatus, logApiUsage } from '@/lib/ai/budget';
import type { SttTranscriptionResult, SttUnavailableResult } from './types';

function normalizeAudioMimeType(rawMime: string, filename: string): string {
  const cleaned = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (cleaned.startsWith('audio/')) return cleaned;
  const lower = (filename || '').toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  return 'audio/webm';
}

export async function transcribeJapaneseAudio(params: {
  audioBlob: Blob;
  filename: string;
  durationSeconds?: number;
}): Promise<SttTranscriptionResult | SttUnavailableResult> {
  const fullCfg = getProviderConfig();
  const cfg = fullCfg.stt;
  if (!cfg.configured || cfg.provider === 'none') {
    return {
      ok: false,
      code: 'unconfigured',
      fallbackToBrowserStt: true,
      messageZh: '未設定伺服器 STT，請改用瀏覽器原生日文語音辨識（ja-JP）或手動輸入日文。',
    };
  }

  const budget = getBudgetStatus();
  if (budget.exceeded) {
    return {
      ok: false,
      code: 'budget_exceeded',
      fallbackToBrowserStt: true,
      messageZh: '已達估算 API 費用上限，請暫時使用瀏覽器語音辨識（ja-JP）。',
    };
  }

  try {
    if (cfg.provider === 'gemini') {
      const base = (
        cfg.baseUrl || 'https://generativelanguage.googleapis.com/v1beta'
      ).replace(/\/$/, '');
      const arrayBuf = await params.audioBlob.arrayBuffer();
      const base64Audio = Buffer.from(arrayBuf).toString('base64');
      const mimeType = normalizeAudioMimeType(params.audioBlob.type, params.filename);

      const candidateModels = Array.from(
        new Set([cfg.model, ...fullCfg.llm.fallbackModels, 'gemini-3.8-flash', 'gemini-3.5-flash-lite'])
      );

      let lastStatus = 0;
      let lastErrTxt = '';

      for (const modelName of candidateModels) {
        const url = `${base}/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);
        let res: Response;
        try {
          res = await fetch(url, {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: 'Transcribe this Japanese speech accurately into natural Japanese text (kanji/kana). Output ONLY the exact spoken Japanese transcript with NO translation, NO notes, NO romaji, and NO quotation marks. If no clear speech is audible, output an empty string.',
                    },
                    {
                      inlineData: {
                        mimeType,
                        data: base64Audio,
                      },
                    },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0,
                maxOutputTokens: 1200,
              },
            }),
          });
        } catch {
          clearTimeout(timer);
          lastStatus = 504;
          continue;
        }
        clearTimeout(timer);

        if (res.ok) {
          const json = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const transcriptJa = (json.candidates?.[0]?.content?.parts?.[0]?.text || '')
            .replace(/^["「『\s]+|["」』\s]+$/g, '')
            .trim();

          logApiUsage({
            service: 'stt',
            provider: 'gemini',
            model: modelName,
            inputUnits: Math.max(5, Math.round(params.durationSeconds ?? 10)),
            cacheHit: false,
          });

          return {
            ok: true,
            transcriptJa,
            provider: 'gemini',
            model: modelName,
          };
        }

        lastStatus = res.status;
        lastErrTxt = await res.text().catch(() => '');
        if (/location is not supported|API key not valid/i.test(lastErrTxt)) break;
        if (lastStatus !== 503 && lastStatus !== 429 && lastStatus !== 404 && lastStatus < 500) break;
        await new Promise((r) => setTimeout(r, 600));
      }

      return {
        ok: false,
        code: 'provider_error',
        fallbackToBrowserStt: true,
        messageZh: `Gemini 語音辨識暫時無法使用 (${lastStatus})，請重試或直接手動輸入日文。`,
      };
    }

    // OpenAI Whisper / OpenAI-compatible STT
    const base = (cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    const formData = new FormData();
    formData.append('file', params.audioBlob, params.filename || 'recording.webm');
    formData.append('model', cfg.model);
    formData.append('language', 'ja');

    const res = await fetch(`${base}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: formData,
    });

    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      return {
        ok: false,
        code: 'provider_error',
        fallbackToBrowserStt: true,
        messageZh: `語音辨識服務錯誤 (${res.status})：${errTxt.slice(0, 140)}`,
      };
    }

    const data = (await res.json()) as { text?: string };
    const transcriptJa = (data.text || '').trim();

    logApiUsage({
      service: 'stt',
      provider: cfg.provider,
      model: cfg.model,
      inputUnits: Math.max(5, Math.round(params.durationSeconds ?? 15)),
      cacheHit: false,
    });

    return {
      ok: true,
      transcriptJa,
      provider: cfg.provider,
      model: cfg.model,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'provider_error',
      fallbackToBrowserStt: true,
      messageZh: `語音辨識連線異常：${err instanceof Error ? err.message : '未知錯誤'}`,
    };
  }
}
