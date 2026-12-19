import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getProviderConfig } from '@/lib/ai/config';
import { getBudgetStatus, logApiUsage } from '@/lib/ai/budget';
import { normalizeJapaneseForTts } from '@/lib/japanese/reading';
import type { TtsSynthesisResult, TtsUnavailableResult } from './types';

const OPENAI_VOICE_HINT_MAP: Record<string, string> = {
  female_calm: 'nova',
  male_calm: 'onyx',
  female_bright: 'shimmer',
  male_casual: 'echo',
};

const GEMINI_VOICE_HINT_MAP: Record<string, string> = {
  female_calm: 'Kore',
  male_calm: 'Charon',
  female_bright: 'Aoede',
  male_casual: 'Puck',
};

/**
 * Wraps raw 16-bit signed little-endian PCM bytes (e.g. Gemini TTS audio/L16;rate=24000)
 * into a standard RIFF WAV buffer playable natively on iOS Safari / WKWebView & desktop browsers.
 */
export function pcm16ToWavBuffer(
  pcmData: Buffer,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20);  // AudioFormat = 1 (PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]);
}

/**
 * Ensures TTS input contains Japanese text without Traditional Chinese explanations
 * mixed in (Section 8: never mix Chinese instructions into Japanese listening audio).
 */
export function sanitizeJapaneseTtsText(rawText: string): {
  ok: boolean;
  text: string;
  reasonZh?: string;
} {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { ok: false, text: '', reasonZh: '語音文字不可為空。' };
  }
  const hasKana = /[\u3040-\u309F\u30A0-\u30FF]/.test(cleaned);
  const hasTraditionalOnlyIndicators = /[這們為說請點裡嗎麼個點進開關翻譯說明]/.test(cleaned);
  if (hasTraditionalOnlyIndicators) {
    return {
      ok: false,
      text: '',
      reasonZh: '偵測到疑似中文說明文字；日文聽力音訊禁止混入中文，以避免語音引擎誤讀。',
    };
  }
  if (!hasKana && cleaned.length > 6) {
    return {
      ok: false,
      text: '',
      reasonZh: '語音內容缺少日文假名，為避免誤讀為中文，已取消合成。',
    };
  }
  return { ok: true, text: cleaned.slice(0, 1500) };
}

function resolveCacheDir(): string {
  const dir = process.env.TTS_CACHE_DIR
    ? path.resolve(process.cwd(), process.env.TTS_CACHE_DIR)
    : path.resolve(process.cwd(), 'data', 'tts-cache');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Prevent concurrent duplicate requests (e.g. look-ahead prefetch + immediate play) from hitting Gemini twice
const inFlightTts = new Map<string, Promise<TtsSynthesisResult | TtsUnavailableResult>>();

export async function synthesizeJapaneseSpeech(params: {
  textJa: string;
  voiceHint?: string;
  speed?: number;
}): Promise<TtsSynthesisResult | TtsUnavailableResult> {
  const sanitized = sanitizeJapaneseTtsText(params.textJa);
  if (!sanitized.ok) {
    return {
      ok: false,
      code: 'invalid_text',
      fallbackToBrowserTts: false,
      messageZh: sanitized.reasonZh || '無效的日文語音文字。',
    };
  }

  const cfg = getProviderConfig().tts;
  if (!cfg.configured || cfg.provider === 'none') {
    return {
      ok: false,
      code: 'unconfigured',
      fallbackToBrowserTts: true,
      messageZh: '未設定伺服器 TTS Provider，已切換為瀏覽器原生日文合成語音（ja-JP）。',
    };
  }

  const speed = Math.min(1.4, Math.max(0.7, params.speed ?? 1.0));
  const voice =
    cfg.provider === 'gemini'
      ? (params.voiceHint && GEMINI_VOICE_HINT_MAP[params.voiceHint]) || cfg.defaultVoice || 'Kore'
      : (params.voiceHint && OPENAI_VOICE_HINT_MAP[params.voiceHint]) || cfg.defaultVoice || 'alloy';

  const ext = cfg.provider === 'voicevox' || cfg.provider === 'gemini' ? 'wav' : 'mp3';
  const contentType = ext === 'wav' ? 'audio/wav' : 'audio/mpeg';

  // Convert numbers+counters/katakana (e.g. "2ブロック" -> "にブロック", "21時" -> "にじゅういちじ")
  // and slipped Chinese loanwords ("利口酒" -> "リキュール") ONLY for TTS synthesis input so
  // multilingual Gemini TTS never reads digits in English ("two") or misreads Chinese words.
  const ttsText = normalizeJapaneseForTts(sanitized.text);

  // For Gemini TTS, generate at natural base speed & cache once so speed changes on client reuse cache!
  const cacheSpeedKey = cfg.provider === 'gemini' ? 'natural' : speed.toFixed(2);
  const hash = crypto
    .createHash('sha256')
    .update(`${cfg.provider}|${cfg.model}|${voice}|${cacheSpeedKey}|v2|${ttsText}`)
    .digest('hex');

  const cachePath = path.join(resolveCacheDir(), `${hash}.${ext}`);
  if (fs.existsSync(cachePath)) {
    const audioBuffer = fs.readFileSync(cachePath);
    logApiUsage({
      service: 'tts',
      provider: cfg.provider,
      model: cfg.model,
      inputUnits: sanitized.text.length,
      cacheHit: true,
    });
    return {
      ok: true,
      audioBuffer,
      contentType,
      provider: cfg.provider,
      model: cfg.model,
      voice,
      cacheHit: true,
      isSyntheticVoice: true,
      attributionLabelZh: `AI 神經網路語音（${cfg.provider}・快取命中・非真人母語錄音）`,
    };
  }

  const existingPromise = inFlightTts.get(hash);
  if (existingPromise) {
    return existingPromise;
  }

  const runPromise = (async (): Promise<TtsSynthesisResult | TtsUnavailableResult> => {
    // Budget check before external paid TTS call
    if (cfg.provider !== 'voicevox') {
      const budget = getBudgetStatus();
      if (budget.exceeded) {
        return {
          ok: false,
          code: 'budget_exceeded',
          fallbackToBrowserTts: true,
          messageZh:
            '已達估算 API 費用上限，新語音改由瀏覽器原生日文合成語音播放（已快取音檔仍可免費播放）。',
        };
      }
    }

    try {
      let audioBuffer: Buffer;
      let finalContentType = contentType;

      if (cfg.provider === 'gemini') {
        const base = (
          cfg.baseUrl || 'https://generativelanguage.googleapis.com/v1beta'
        ).replace(/\/$/, '');

        const stylePrompt =
          params.voiceHint === 'male_casual' || params.voiceHint === 'female_bright'
            ? 'Speak in 100% standard natural Tokyo conversational Japanese like a real native speaker chatting with a friend. Smooth pitch accent, natural phrasing, zero robotic pauses. Pronounce ALL numbers, counters, and katakana loanwords strictly in Japanese (NEVER English).'
            : 'Speak in 100% standard warm, fluent everyday Tokyo Japanese like a real native speaker in Japan. Smooth natural intonation and realistic conversational rhythm, zero robotic pauses. Pronounce ALL numbers, counters, and katakana loanwords strictly in Japanese (NEVER English).';

        const ttsCandidates = Array.from(
          new Set([cfg.model, 'gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'])
        );
        let res: Response | null = null;
        let lastErrTxt = '';

        // Allow up to 2 passes with gentle backoff on 429/503/timeout so mid-dialogue sentences
        // don't abruptly drop to robotic browser TTS during a brief Gemini Free Tier burst limit.
        const maxPasses = 2;
        outer: for (let pass = 0; pass < maxPasses; pass++) {
          if (pass > 0) {
            await new Promise((r) => setTimeout(r, 1200 * pass));
          }
          for (const ttsModel of ttsCandidates) {
            const url = `${base}/models/${encodeURIComponent(ttsModel)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 14_000);
            let attemptRes: Response;
            try {
              attemptRes = await fetch(url, {
                method: 'POST',
                signal: controller.signal,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  contents: [
                    {
                      parts: [
                        {
                          text: ttsText,
                          speechMetadata: { style: stylePrompt },
                        },
                      ],
                    },
                  ],
                  generationConfig: {
                    responseModalities: ['AUDIO'],
                    speechConfig: {
                      voiceConfig: {
                        prebuiltVoiceConfig: {
                          voiceName: voice,
                        },
                      },
                    },
                  },
                }),
              });
            } catch {
              clearTimeout(timer);
              continue;
            }
            clearTimeout(timer);
            if (attemptRes.ok) {
              res = attemptRes;
              break outer;
            }
            lastErrTxt = await attemptRes.text().catch(() => '');
            res = attemptRes;
            if (/location is not supported|API key not valid/i.test(lastErrTxt)) break outer;
            if (attemptRes.status === 429) {
              await new Promise((r) => setTimeout(r, 900));
              continue;
            }
            if (attemptRes.status !== 503 && attemptRes.status < 500) break outer;
          }
        }

        if (!res || !res.ok) {
          const isGeoBlocked = /location is not supported/i.test(lastErrTxt);
          return {
            ok: false,
            code: 'provider_error',
            fallbackToBrowserTts: true,
            messageZh: isGeoBlocked
              ? 'Gemini TTS 拒絕目前伺服器地區（請將 Render 改開在 Oregon US West），已暫時退回瀏覽器語音。'
              : `Gemini TTS 暫時忙碌 (${res?.status || 503})，已自動改用瀏覽器語音。`,
          };
        }

        const json = (await res.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{
                inlineData?: { mimeType?: string; data?: string };
              }>;
            };
          }>;
        };
        const inline = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
        if (!inline?.data) {
          return {
            ok: false,
            code: 'provider_error',
            fallbackToBrowserTts: true,
            messageZh: 'Gemini TTS 未回傳音訊資料，已自動改用瀏覽器語音。',
          };
        }

        const rawBytes = Buffer.from(inline.data, 'base64');
        const mime = (inline.mimeType || '').toLowerCase();
        if (mime.includes('wav') || mime.includes('mpeg') || mime.includes('mp3')) {
          audioBuffer = rawBytes;
          finalContentType = mime.includes('mp3') || mime.includes('mpeg') ? 'audio/mpeg' : 'audio/wav';
        } else {
          const rateMatch = mime.match(/rate=(\d+)/);
          const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
          audioBuffer = pcm16ToWavBuffer(rawBytes, sampleRate, 1, 16);
          finalContentType = 'audio/wav';
        }
      } else if (cfg.provider === 'voicevox') {
        const base = cfg.baseUrl.replace(/\/$/, '');
        const queryRes = await fetch(
          `${base}/audio_query?text=${encodeURIComponent(ttsText)}&speaker=${cfg.voicevoxSpeakerId}`,
          { method: 'POST' }
        );
        if (!queryRes.ok) {
          return {
            ok: false,
            code: 'provider_error',
            fallbackToBrowserTts: true,
            messageZh: `本機 VOICEVOX 無法連線 (${queryRes.status})，改用瀏覽器日文合成語音。`,
          };
        }
        const queryJson = (await queryRes.json()) as Record<string, unknown>;
        queryJson.speedScale = speed;

        const synthRes = await fetch(
          `${base}/synthesis?speaker=${cfg.voicevoxSpeakerId}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(queryJson),
          }
        );
        if (!synthRes.ok) {
          return {
            ok: false,
            code: 'provider_error',
            fallbackToBrowserTts: true,
            messageZh: `VOICEVOX 合成失敗 (${synthRes.status})，改用瀏覽器日文合成語音。`,
          };
        }
        audioBuffer = Buffer.from(await synthRes.arrayBuffer());
      } else {
        const base = (cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
        const res = await fetch(`${base}/audio/speech`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          body: JSON.stringify({
            model: cfg.model,
            voice,
            input: ttsText,
            speed,
            response_format: 'mp3',
          }),
        });
        if (!res.ok) {
          return {
            ok: false,
            code: 'provider_error',
            fallbackToBrowserTts: true,
            messageZh: `伺服器 TTS 呼叫失敗 (${res.status})，已暫時改用瀏覽器日文合成語音。`,
          };
        }
        audioBuffer = Buffer.from(await res.arrayBuffer());
      }

      fs.writeFileSync(cachePath, audioBuffer);
      logApiUsage({
        service: 'tts',
        provider: cfg.provider,
        model: cfg.model,
        inputUnits: sanitized.text.length,
        cacheHit: false,
      });

      return {
        ok: true,
        audioBuffer,
        contentType: finalContentType,
        provider: cfg.provider,
        model: cfg.model,
        voice,
        cacheHit: false,
        isSyntheticVoice: true,
        attributionLabelZh: `AI 神經網路語音（${cfg.provider}・${cfg.model}・非真人母語錄音）`,
      };
    } catch (err) {
      return {
        ok: false,
        code: 'provider_error',
        fallbackToBrowserTts: true,
        messageZh: `語音合成異常：${err instanceof Error ? err.message : '未知錯誤'}，改用瀏覽器日文合成語音。`,
      };
    }
  })();

  inFlightTts.set(hash, runPromise);
  try {
    return await runPromise;
  } finally {
    inFlightTts.delete(hash);
  }
}
