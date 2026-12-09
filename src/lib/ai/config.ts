/**
 * Server-only AI & Speech provider configuration.
 * NEVER import this module into Client Components.
 */

import { isFirebaseConfigured } from '@/lib/db/firestore-sync';
import { isPinProtectionEnabled } from '@/lib/auth/pin';

export type LlmProviderType = 'openai' | 'gemini' | 'anthropic' | 'openai_compatible' | 'none';
export type SttProviderType = 'gemini' | 'openai' | 'none';
export type TtsProviderType = 'gemini' | 'openai' | 'voicevox' | 'none';

export interface ProviderRuntimeConfig {
  llm: {
    provider: LlmProviderType;
    apiKey: string;
    model: string;
    fallbackModels: string[];
    baseUrl: string;
    configured: boolean;
  };
  backupLlm: {
    provider: 'openai_compatible' | 'none';
    apiKey: string;
    model: string;
    fallbackModels: string[];
    baseUrl: string;
    configured: boolean;
  };
  stt: {
    provider: SttProviderType;
    apiKey: string;
    model: string;
    baseUrl: string;
    configured: boolean;
  };
  tts: {
    provider: TtsProviderType;
    apiKey: string;
    model: string;
    defaultVoice: string;
    baseUrl: string;
    voicevoxSpeakerId: number;
    configured: boolean;
  };
}

export interface PublicCapabilities {
  llmConfigured: boolean;
  llmProvider: LlmProviderType;
  llmModel: string | null;
  backupLlmConfigured: boolean;
  backupLlmModel: string | null;
  backupLlmKeyFormatWarningZh: string | null;
  sttConfigured: boolean;
  sttProvider: SttProviderType;
  ttsConfigured: boolean;
  ttsProvider: TtsProviderType;
  storageMode: 'local_sqlite' | 'firebase_firestore';
  crossDeviceSyncEnabled: boolean;
  pinProtectionEnabled: boolean;
  limitationsZh: string[];
  dataTransmissionNoticeZh: string[];
}

export function getProviderConfig(): ProviderRuntimeConfig {
  const llmProvider = (process.env.LLM_PROVIDER || 'gemini').toLowerCase() as LlmProviderType;
  const llmApiKey = (process.env.LLM_API_KEY || '').trim();
  const defaultModelForProvider =
    llmProvider === 'gemini'
      ? 'gemini-4-hydrogen'
      : llmProvider === 'anthropic'
        ? 'claude-3-5-haiku-latest'
        : 'gpt-4o-mini';
  const llmModel = (process.env.LLM_MODEL || defaultModelForProvider).trim();
  const customFallbacks = (process.env.LLM_FALLBACK_MODELS || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const defaultGeminiFallbacks = [
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-flash-latest',
  ];
  const fallbackModels = (
    customFallbacks.length > 0
      ? customFallbacks
      : llmProvider === 'gemini'
        ? defaultGeminiFallbacks
        : []
  ).filter((m) => m !== llmModel);
  const llmBaseUrl = (process.env.LLM_BASE_URL || '').trim();
  const llmConfigured = llmProvider !== 'none' && llmApiKey.length > 0;

  // Optional zero-cost cross-provider backup (defaults to Groq Free Tier: qwen/qwen3.8-27b)
  // Triggered automatically whenever primary provider (e.g. Google Gemini) has a 503/timeout outage.
  const backupApiKey = (process.env.BACKUP_LLM_API_KEY || process.env.GROQ_API_KEY || '').trim();
  const backupBaseUrl = (
    process.env.BACKUP_LLM_BASE_URL || 'https://api.groq.com/openai/v1'
  ).trim();
  const backupModel = (process.env.BACKUP_LLM_MODEL || 'qwen/qwen3.8-27b').trim();
  const backupFallbacks = (
    process.env.BACKUP_LLM_FALLBACK_MODELS || 'openai/gpt-oss-20b,openai/gpt-oss-120b'
  )
    .split(',')
    .map((m) => m.trim())
    .filter((m) => m && m !== backupModel);
  const backupConfigured = backupApiKey.length > 0;

  // Default STT to 'none' so the client uses instant, real-time live speech recognition
  // (word-by-word preview, zero upload latency). Server STT (openai / gemini) is opt-in via STT_PROVIDER.
  const inferredSttProvider = process.env.STT_PROVIDER || 'none';
  const sttProvider = inferredSttProvider.toLowerCase() as SttProviderType;
  const sttApiKey = (process.env.STT_API_KEY || llmApiKey).trim();
  const sttDefaultModel = sttProvider === 'gemini' ? llmModel : 'whisper-1';
  const sttModel = (process.env.STT_MODEL || sttDefaultModel).trim();
  const sttBaseUrl = (process.env.STT_BASE_URL || '').trim();
  const sttConfigured = sttProvider !== 'none' && sttApiKey.length > 0;

  const inferredTtsProvider =
    process.env.TTS_PROVIDER ||
    (llmProvider === 'gemini' && llmConfigured ? 'gemini' : llmProvider === 'openai' && llmConfigured ? 'openai' : 'none');
  const ttsProvider = inferredTtsProvider.toLowerCase() as TtsProviderType;
  const ttsApiKey = (process.env.TTS_API_KEY || llmApiKey).trim();
  const ttsDefaultModel =
    ttsProvider === 'gemini' ? 'gemini-3.8-flash-lite-tts' : 'gpt-4o-mini-tts';
  const ttsModel = (process.env.TTS_MODEL || ttsDefaultModel).trim();
  const ttsDefaultVoice = (
    process.env.TTS_DEFAULT_VOICE || (ttsProvider === 'gemini' ? 'Kore' : 'alloy')
  ).trim();
  const ttsBaseUrl = (
    process.env.TTS_BASE_URL ||
    process.env.VOICEVOX_BASE_URL ||
    ''
  ).trim();
  const voicevoxSpeakerId = Number(process.env.VOICEVOX_SPEAKER_ID || '1') || 1;
  const ttsConfigured =
    ttsProvider === 'voicevox'
      ? ttsBaseUrl.length > 0
      : ttsProvider !== 'none' && ttsApiKey.length > 0;

  return {
    llm: {
      provider: llmConfigured ? llmProvider : 'none',
      apiKey: llmApiKey,
      model: llmModel,
      fallbackModels,
      baseUrl: llmBaseUrl,
      configured: llmConfigured,
    },
    backupLlm: {
      provider: backupConfigured ? 'openai_compatible' : 'none',
      apiKey: backupApiKey,
      model: backupModel,
      fallbackModels: backupFallbacks,
      baseUrl: backupBaseUrl,
      configured: backupConfigured,
    },
    stt: {
      provider: sttConfigured ? sttProvider : 'none',
      apiKey: sttApiKey,
      model: sttModel,
      baseUrl: sttBaseUrl,
      configured: sttConfigured,
    },
    tts: {
      provider: ttsConfigured ? ttsProvider : 'none',
      apiKey: ttsApiKey,
      model: ttsModel,
      defaultVoice: ttsDefaultVoice,
      baseUrl: ttsBaseUrl,
      voicevoxSpeakerId,
      configured: ttsConfigured,
    },
  };
}

/**
 * Safe capability summary returned to the browser. Contains ZERO secrets or keys.
 */
export function getPublicCapabilities(): PublicCapabilities {
  const cfg = getProviderConfig();
  const limitationsZh: string[] = [];

  if (!cfg.llm.configured) {
    limitationsZh.push(
      '未設定 LLM_API_KEY：每日課程使用內建精選 Zone 1–4 教材；即時動態 AI 口說回覆與 AI 個人化深度回饋目前停用（不會用假 AI 回覆冒充）。'
    );
  }
  if (!cfg.stt.configured) {
    limitationsZh.push(
      '未設定伺服器 STT（Whisper）：麥克風語音辨識將使用瀏覽器原生 Web Speech API (ja-JP)，並提供手動日文補輸選項。'
    );
  }
  if (!cfg.tts.configured) {
    limitationsZh.push(
      '未設定伺服器 TTS：日文朗讀將使用瀏覽器原生日文合成語音 (ja-JP)，屬於合成語音而非真人錄音。'
    );
  }

  const firebaseEnabled = isFirebaseConfigured();
  const pinEnabled = isPinProtectionEnabled();

  const dataTransmissionNoticeZh: string[] = [
    firebaseEnabled
      ? '已啟用 Firebase Firestore 雲端資料庫同步：您的個人學習設定、課程紀錄、聽力與口說紀錄、四維度詞彙、文法弱點與真實媒體筆記皆會同步保存至您專屬的 Firebase 專案；跟讀錄音檔預設仍僅存於手機／瀏覽器本機 IndexedDB。'
      : '目前為本機 SQLite 模式（data/nihongo-lab.sqlite）；跟讀錄音預設僅存於瀏覽器本機 IndexedDB。若部署於雲端並設定 Firebase Firestore，即可永久雲端保存與跨裝置同步。',
  ];

  if (cfg.llm.configured) {
    dataTransmissionNoticeZh.push(
      `已啟用外部 LLM（${cfg.llm.provider} / ${cfg.llm.model}）：僅於生成課程、AI 對話與口說回饋時傳送「精簡學習摘要」與當次日文對話文字，不傳送全量歷史資料庫。`
    );
  }
  if (cfg.stt.configured) {
    dataTransmissionNoticeZh.push(
      `已啟用外部語音辨識（${cfg.stt.provider} / ${cfg.stt.model}）：使用伺服器轉錄時會將當次日文語音片段送至該服務進行辨識。`
    );
  }
  if (cfg.tts.configured) {
    dataTransmissionNoticeZh.push(
      cfg.tts.provider === 'voicevox'
        ? `已啟用本機 VOICEVOX（${cfg.tts.baseUrl}）：日文語音合成完全於您指定的本機端點執行。`
        : `已啟用外部語音合成（${cfg.tts.provider} / ${cfg.tts.model}）：僅傳送純日文教材文字並快取於本機磁碟以節省費用。`
    );
  }
  if (!cfg.llm.configured && !cfg.stt.configured && !cfg.tts.configured) {
    dataTransmissionNoticeZh.push(
      '目前未啟用任何外部付費 AI API；若使用瀏覽器內建 Web Speech 語音辨識，部分瀏覽器（如 Chrome）可能會透過瀏覽器廠商語音服務處理語音。'
    );
  }

  let backupLlmKeyFormatWarningZh: string | null = null;
  if (cfg.backupLlm.configured) {
    const k = cfg.backupLlm.apiKey;
    const isGroq = cfg.backupLlm.baseUrl.includes('groq.com');
    if (k.includes('...') || k.length < 20) {
      backupLlmKeyFormatWarningZh = '偵測到 BACKUP_LLM_API_KEY 長度異常或含有「...」，可能複製到了網頁遮罩縮略字，請重新產生並按 Copy 按鈕完整貼上。';
    } else if (isGroq && !k.startsWith('gsk_')) {
      backupLlmKeyFormatWarningZh = 'Groq API Key 必須以「gsk_」開頭，您貼上的金鑰開頭似乎少了字元（例如少了 gs），請重新完整複製貼上。';
    }
  }

  return {
    llmConfigured: cfg.llm.configured,
    llmProvider: cfg.llm.provider,
    llmModel: cfg.llm.configured ? cfg.llm.model : null,
    backupLlmConfigured: cfg.backupLlm.configured,
    backupLlmModel: cfg.backupLlm.configured ? cfg.backupLlm.model : null,
    backupLlmKeyFormatWarningZh,
    sttConfigured: cfg.stt.configured,
    sttProvider: cfg.stt.provider,
    ttsConfigured: cfg.tts.configured,
    ttsProvider: cfg.tts.provider,
    storageMode: firebaseEnabled ? 'firebase_firestore' : 'local_sqlite',
    crossDeviceSyncEnabled: firebaseEnabled,
    pinProtectionEnabled: pinEnabled,
    limitationsZh,
    dataTransmissionNoticeZh,
  };
}
