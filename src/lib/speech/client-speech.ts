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

let activeAudioEl: HTMLAudioElement | null = null;

export function stopJapaneseSpeech(): void {
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.currentTime = 0;
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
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
  const speed = Math.min(1.4, Math.max(0.7, options.speed ?? 1.0));

  // 1. Try Server TTS first (Gemini / OpenAI / VOICEVOX with SHA-256 disk cache) with strict 8.5s timeout
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_500);
    const res = await fetch('/api/speech/tts', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        textJa: options.textJa,
        voiceHint: options.voiceHint,
        speed,
      }),
    });
    clearTimeout(timer);

    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.startsWith('audio/')) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = speed;
      activeAudioEl = audio;
      const rawAttr = res.headers.get('X-Voice-Attribution');
      const attr = rawAttr
        ? decodeURIComponent(rawAttr)
        : 'AI 合成語音（非真人母語錄音）';

      options.onStart?.(attr);
      audio.onended = () => {
        URL.revokeObjectURL(url);
        activeAudioEl = null;
        options.onEnd?.();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        activeAudioEl = null;
        options.onError?.('音訊播放失敗，請重試。');
      };
      await audio.play();
      return;
    }
  } catch {
    // Fallback cleanly to browser Web Speech API
  }

  // 2. Browser Web Speech API (ja-JP) fallback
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
      // Prefer enhanced / neural / Siri Japanese voices on iOS & macOS over robotic compact voices
      const highQuality = jaVoices.filter((v) =>
        /siri|enhanced|premium|natural|nanami|keita|o-ren|hattori/i.test(v.name)
      );
      const pool = highQuality.length > 0 ? highQuality : jaVoices;
      if (options.voiceHint?.includes('male') && pool.length > 1) {
        utterance.voice = pool[1];
      } else {
        utterance.voice = pool[0];
      }
    }
  }

  utterance.onstart = () => {
    const voiceName = utterance.voice?.name || '系統預設 ja-JP';
    options.onStart?.(`瀏覽器合成語音（${voiceName}・非真人母語錄音）`);
  };
  utterance.onend = () => options.onEnd?.();
  utterance.onerror = () => {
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
      '目前瀏覽器不支援 Web Speech API 日文語音辨識（建議使用 Chrome / Edge，或於後端設定 Whisper STT）。您仍可直接輸入日文。'
    );
    return null;
  }

  if (!navigator.onLine) {
    callbacks.onError('目前處於離線狀態，瀏覽器語音辨識需要網路連線。您可以改為手動輸入日文或待連線後重試。');
    return null;
  }

  const isIos =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  // Release any playing TTS audio first so iOS AVAudioSession does not abort recognition
  stopJapaneseSpeech();

  let manualStop = false;
  const recognition = new Ctor();
  recognition.lang = 'ja-JP';
  recognition.interimResults = true;
  // iOS Safari / WKWebView is much more stable with continuous = false
  recognition.continuous = !isIos;

  recognition.onresult = (event) => {
    let combined = '';
    let hasFinal = false;
    for (let i = 0; i < event.results.length; i++) {
      combined += event.results[i][0].transcript;
      if (event.results[i].isFinal) hasFinal = true;
    }
    callbacks.onTranscript(combined.trim(), hasFinal);
  };

  recognition.onerror = (ev) => {
    if (manualStop && ev.error === 'aborted') {
      return;
    }
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      callbacks.onError('麥克風權限遭拒，請在系統設定允許此 App 使用麥克風後重試。');
    } else if (ev.error === 'network') {
      callbacks.onError('語音辨識網路中斷，請確認網路連線後重試，或先手動輸入日文。');
    } else if (ev.error === 'no-speech') {
      callbacks.onError('未偵測到聲音，請靠近麥克風再試一次。');
    } else if (ev.error === 'aborted') {
      callbacks.onError('iOS 語音通道剛切換中斷，請再點一次開始說話即可（或直接用 iPhone 鍵盤麥克風聽寫）。');
    } else {
      callbacks.onError(`語音辨識中斷（${ev.error}），請重試或改手動輸入。`);
    }
  };

  recognition.onend = () => callbacks.onEnd();

  try {
    recognition.start();
  } catch {
    callbacks.onError('無法啟動麥克風語音辨識，請檢查瀏覽器權限。');
    return null;
  }

  return {
    stop: () => {
      manualStop = true;
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
  };
}
