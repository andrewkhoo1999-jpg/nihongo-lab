'use client';

export interface PlaySpeechOptions {
  textJa: string;
  voiceHint?: string;
  speed?: number;
  browserVoiceName?: string;
  onStart?: (attributionZh: string) => void;
  onEnd?: () => void;
  onError?: (messageZh: string) => void;
}

let sharedAudioEl: HTMLAudioElement | null = null;
let audioUnlocked = false;
let currentPlaySeq = 0;

// Tiny 44-byte silent PCM WAV used solely to unlock iOS Safari / WKWebView HTMLAudioElement
// synchronously inside a user tap so subsequent dialogue sentences never hit NotAllowedError.
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

interface CachedAudioEntry {
  url: string;
  attribution: string;
}

const MAX_CLIENT_AUDIO_CACHE = 80;
const clientAudioCache = new Map<string, CachedAudioEntry>();
const clientInFlightFetches = new Map<string, Promise<CachedAudioEntry | null>>();

function audioCacheKey(textJa: string, voiceHint?: string): string {
  return `${voiceHint || 'default'}|${textJa.replace(/\s+/g, ' ').trim()}`;
}

function getOrCreateSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
  }
  return sharedAudioEl;
}

/**
 * Must be called synchronously inside a user click/tap handler before playing multi-sentence
 * dialogue so iOS WKWebView/Safari keeps the single HTMLAudioElement unlocked for sentences 2–N.
 */
export function unlockJapaneseAudio(): void {
  if (audioUnlocked) return;
  const audio = getOrCreateSharedAudio();
  if (!audio) return;
  try {
    audio.src = SILENT_WAV_DATA_URI;
    audio.muted = true;
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        audio.pause();
        audio.muted = false;
        audioUnlocked = true;
      }).catch(() => {
        audio.muted = false;
      });
    } else {
      audio.muted = false;
      audioUnlocked = true;
    }
  } catch {
    audio.muted = false;
  }
}

export function stopJapaneseSpeech(): void {
  currentPlaySeq += 1;
  if (sharedAudioEl) {
    sharedAudioEl.onended = null;
    sharedAudioEl.onerror = null;
    try {
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

async function fetchServerTtsAudio(
  textJa: string,
  voiceHint?: string,
  speed = 1.0
): Promise<CachedAudioEntry | null> {
  const key = audioCacheKey(textJa, voiceHint);
  const cached = clientAudioCache.get(key);
  if (cached) {
    return cached;
  }

  const existing = clientInFlightFetches.get(key);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<CachedAudioEntry | null> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 900));
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 22_000);
        const res = await fetch('/api/speech/tts', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            textJa,
            voiceHint,
            speed,
          }),
        });
        clearTimeout(timer);

        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.startsWith('audio/')) {
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const rawAttr = res.headers.get('X-Voice-Attribution');
          const attribution = rawAttr
            ? decodeURIComponent(rawAttr)
            : 'AI 神經網路語音（非真人母語錄音）';
          const entry: CachedAudioEntry = { url, attribution };

          if (clientAudioCache.size >= MAX_CLIENT_AUDIO_CACHE) {
            const oldestKey = clientAudioCache.keys().next().value;
            if (oldestKey) {
              const old = clientAudioCache.get(oldestKey);
              if (old) URL.revokeObjectURL(old.url);
              clientAudioCache.delete(oldestKey);
            }
          }
          clientAudioCache.set(key, entry);
          return entry;
        }

        // If server explicitly says TTS is unconfigured or invalid text, do not retry!
        if (contentType.includes('application/json')) {
          const json = (await res.json().catch(() => ({}))) as { code?: string };
          if (json.code === 'unconfigured' || json.code === 'invalid_text' || json.code === 'budget_exceeded') {
            return null;
          }
        }
      } catch {
        // Retry once on transient timeout/network error
      }
    }
    return null;
  })();

  clientInFlightFetches.set(key, task);
  try {
    return await task;
  } finally {
    clientInFlightFetches.delete(key);
  }
}

/**
 * Quietly warms up server TTS cache + client Blob cache for the next dialogue sentence
 * so multi-sentence listening plays seamlessly in Gemini Neural Voice with zero gaps.
 */
export function prefetchJapaneseSpeech(textJa: string, voiceHint?: string): void {
  if (typeof window === 'undefined' || !textJa.trim()) return;
  void fetchServerTtsAudio(textJa, voiceHint, 1.0);
}

export function listBrowserJapaneseVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  return window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith('ja'));
}

export async function playJapaneseSpeech(options: PlaySpeechOptions): Promise<void> {
  stopJapaneseSpeech();
  const mySeq = currentPlaySeq;
  const speed = Math.min(1.4, Math.max(0.7, options.speed ?? 1.0));

  // 1. Try Server TTS first (Gemini / OpenAI / VOICEVOX with client + server cache)
  const serverEntry = await fetchServerTtsAudio(options.textJa, options.voiceHint, speed);
  if (mySeq !== currentPlaySeq) {
    // Playback was stopped or superseded while fetching
    return;
  }

  if (serverEntry) {
    const audio = getOrCreateSharedAudio();
    if (audio) {
      try {
        audio.onended = null;
        audio.onerror = null;
        audio.src = serverEntry.url;
        audio.muted = false;
        audio.playbackRate = speed;

        audio.onended = () => {
          if (mySeq !== currentPlaySeq) return;
          options.onEnd?.();
        };
        audio.onerror = () => {
          if (mySeq !== currentPlaySeq) return;
          options.onError?.('音訊播放失敗，請重試。');
        };

        options.onStart?.(serverEntry.attribution);
        await audio.play();
        audioUnlocked = true;
        return;
      } catch {
        if (mySeq !== currentPlaySeq) return;
        // If playback itself failed, fall through to browser fallback below
      }
    }
  }

  if (mySeq !== currentPlaySeq) {
    return;
  }

  // 2. Browser Web Speech API (ja-JP) fallback (only when server TTS is unavailable)
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    options.onError?.('此瀏覽器不支援語音合成，請於設定啟用伺服器 TTS。');
    return;
  }

  const utterance = new SpeechSynthesisUtterance(options.textJa);
  utterance.lang = 'ja-JP';
  utterance.rate = speed;

  const jaVoices = listBrowserJapaneseVoices();
  if (jaVoices.length > 0) {
    if (options.browserVoiceName) {
      const exact = jaVoices.find((v) => v.name === options.browserVoiceName);
      if (exact) utterance.voice = exact;
    } else {
      // Rank Premium/Enhanced/Siri/Natural voices (including Traditional Chinese & Japanese iOS labels)
      // strictly ahead of compact Kyoko.
      const scoreVoice = (v: SpeechSynthesisVoice): number => {
        const n = v.name.toLowerCase();
        if (/premium|優質|プレミアム/.test(n)) return 5;
        if (/siri|neural|natural|nanami|keita/.test(n)) return 4;
        if (/enhanced|進階|高音質|拡張/.test(n)) return 3;
        if (/o-ren|hattori|otoya/.test(n)) return 2;
        return 1;
      };
      const sorted = [...jaVoices].sort((a, b) => scoreVoice(b) - scoreVoice(a));
      const topScore = scoreVoice(sorted[0]);
      const pool = sorted.filter((v) => scoreVoice(v) >= Math.max(2, topScore - 1));
      const candidates = pool.length > 0 ? pool : sorted;
      if (options.voiceHint?.includes('male')) {
        const maleMatch = candidates.find((v) => /hattori|otoya|keita|male|男/i.test(v.name));
        utterance.voice = maleMatch || candidates[Math.min(1, candidates.length - 1)];
      } else {
        const femaleMatch = candidates.find((v) => /kyoko|o-ren|nanami|siri|female|女/i.test(v.name));
        utterance.voice = femaleMatch || candidates[0];
      }
    }
  }

  utterance.onstart = () => {
    if (mySeq !== currentPlaySeq) return;
    const voiceName = utterance.voice?.name || '系統預設 ja-JP';
    options.onStart?.(`瀏覽器合成語音（${voiceName}・非真人母語錄音）`);
  };
  utterance.onend = () => {
    if (mySeq !== currentPlaySeq) return;
    options.onEnd?.();
  };
  utterance.onerror = () => {
    if (mySeq !== currentPlaySeq) return;
    options.onError?.('瀏覽器日文語音合成發生錯誤，請確認系統已安裝日文語音套件或啟用伺服器 TTS。');
  };

  window.speechSynthesis.speak(utterance);
}

export interface BrowserRecognitionHandle {
  stop: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function isBrowserSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/**
 * Starts browser-native Japanese speech recognition (ja-JP) with explicit handling
 * for permission denial, offline network errors, and unsupported browsers.
 */
export function startBrowserJapaneseRecognition(callbacks: {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError: (messageZh: string) => void;
  onEnd: () => void;
}): BrowserRecognitionHandle | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, new () => SpeechRecognitionLike>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;

  if (!Ctor) {
    callbacks.onError(
      '目前瀏覽器不支援即時日文語音辨識。請直接點輸入框並按 iPhone 日文鍵盤右下角的麥克風聽寫鍵（同樣即時出字！）。'
    );
    return null;
  }

  if (!navigator.onLine) {
    callbacks.onError('目前處於離線狀態，語音辨識需要網路連線。您可以改為手動輸入日文或待連線後重試。');
    return null;
  }

  const isIos =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  // Release any playing TTS audio first so iOS AVAudioSession does not abort recognition
  stopJapaneseSpeech();

  let manualStop = false;
  let committedText = '';
  let latestSegmentText = '';
  let activeRecognition: SpeechRecognitionLike | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let hasErroredFatally = false;

  const startSession = () => {
    if (manualStop || hasErroredFatally) return;
    const recognition = new Ctor();
    activeRecognition = recognition;
    recognition.lang = 'ja-JP';
    recognition.interimResults = true;
    // On iOS, single-utterance sessions with automatic seamless restart accumulate long speech
    // cleanly without cutting off or triggering continuous-mode aborts.
    recognition.continuous = !isIos;

    latestSegmentText = '';

    recognition.onresult = (event) => {
      let segmentCombined = '';
      let hasFinal = false;
      for (let i = 0; i < event.results.length; i++) {
        segmentCombined += event.results[i][0].transcript;
        if (event.results[i].isFinal) hasFinal = true;
      }
      latestSegmentText = segmentCombined.trim();
      const fullText = [committedText, latestSegmentText].filter(Boolean).join('');
      callbacks.onTranscript(fullText, hasFinal);
    };

    recognition.onerror = (ev) => {
      if (manualStop && (ev.error === 'aborted' || ev.error === 'no-speech')) {
        return;
      }
      if (ev.error === 'no-speech' && isIos && !manualStop) {
        // Brief silence between phrases on iOS: allow onend to restart smoothly
        return;
      }
      hasErroredFatally = true;
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        callbacks.onError('麥克風或語音辨識權限遭拒，請到 iPhone「設定 → 日本語 Lab」開啟麥克風與語音辨識權限。');
      } else if (ev.error === 'network') {
        callbacks.onError('語音辨識網路中斷，請確認網路連線後重試，或按 iPhone 鍵盤麥克風聽寫。');
      } else if (ev.error === 'no-speech') {
        callbacks.onError('未偵測到聲音，請靠近麥克風再試一次。');
      } else if (ev.error === 'aborted') {
        callbacks.onError('iOS 語音通道剛切換中斷，請再點一次開始說話（或直接點輸入框用 iPhone 鍵盤麥克風聽寫）。');
      } else {
        callbacks.onError(`語音辨識中斷（${ev.error}），請重試或用 iPhone 鍵盤麥克風聽寫。`);
      }
    };

    recognition.onend = () => {
      if (latestSegmentText) {
        committedText = [committedText, latestSegmentText].filter(Boolean).join('');
        latestSegmentText = '';
      }
      if (!manualStop && !hasErroredFatally && isIos) {
        // Seamlessly continue listening for multi-sentence Japanese on iOS until user clicks Stop
        restartTimer = setTimeout(() => {
          startSession();
        }, 140);
        return;
      }
      callbacks.onEnd();
    };

    try {
      recognition.start();
    } catch {
      hasErroredFatally = true;
      callbacks.onError('無法啟動即時語音辨識，請再點一次重試或使用 iPhone 鍵盤麥克風。');
      callbacks.onEnd();
    }
  };

  startSession();

  return {
    stop: () => {
      manualStop = true;
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      try {
        activeRecognition?.stop();
      } catch {
        // ignore
      }
    },
  };
}
