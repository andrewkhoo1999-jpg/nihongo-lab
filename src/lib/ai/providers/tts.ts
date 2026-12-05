import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getProviderConfig } from '@/lib/ai/config';
import { getBudgetStatus, logApiUsage } from '@/lib/ai/budget';
import type { TtsSynthesisResult, TtsUnavailableResult } from './types';

const VOICE_HINT_MAP: Record<string, string> = {
  female_calm: 'nova',
  male_calm: 'onyx',
  female_bright: 'shimmer',
  male_casual: 'echo',
};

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
  // Reject obvious Chinese-only instructional markers or zh-TW exclusive characters when no kana exists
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
  const voice = (params.voiceHint && VOICE_HINT_MAP[params.voiceHint]) || cfg.defaultVoice || 'alloy';
  const ext = cfg.provider === 'voicevox' ? 'wav' : 'mp3';
  const contentType = cfg.provider === 'voicevox' ? 'audio/wav' : 'audio/mpeg';

  const hash = crypto
    .createHash('sha256')
    .update(`${cfg.provider}|${cfg.model}|${voice}|${speed.toFixed(2)}|${sanitized.text}`)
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
      attributionLabelZh: `AI 合成語音（${cfg.provider}・快取命中・非真人母語錄音）`,
    };
  }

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

    if (cfg.provider === 'voicevox') {
      const base = cfg.baseUrl.replace(/\/$/, '');
      const queryRes = await fetch(
        `${base}/audio_query?text=${encodeURIComponent(sanitized.text)}&speaker=${cfg.voicevoxSpeakerId}`,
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
          input: sanitized.text,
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
      contentType,
      provider: cfg.provider,
      model: cfg.model,
      voice,
      cacheHit: false,
      isSyntheticVoice: true,
      attributionLabelZh: `AI 合成語音（${cfg.provider}・非真人母語錄音）`,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'provider_error',
      fallbackToBrowserTts: true,
      messageZh: `語音合成異常：${err instanceof Error ? err.message : '未知錯誤'}，改用瀏覽器日文合成語音。`,
    };
  }
}
