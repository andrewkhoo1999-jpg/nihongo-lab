import { getProviderConfig } from '@/lib/ai/config';
import { getBudgetStatus, logApiUsage } from '@/lib/ai/budget';
import type { SttTranscriptionResult, SttUnavailableResult } from './types';

export async function transcribeJapaneseAudio(params: {
  audioBlob: Blob;
  filename: string;
  durationSeconds?: number;
}): Promise<SttTranscriptionResult | SttUnavailableResult> {
  const cfg = getProviderConfig().stt;
  if (!cfg.configured || cfg.provider === 'none') {
    return {
      ok: false,
      code: 'unconfigured',
      fallbackToBrowserStt: true,
      messageZh: '未設定伺服器 STT（Whisper），請改用瀏覽器原生日文語音辨識（ja-JP）或手動輸入日文。',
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
