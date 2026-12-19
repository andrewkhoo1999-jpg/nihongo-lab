'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Mic,
  Play,
  Send,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  CorrectionMode,
  InstantPrompt,
  SpeakingFeedback,
  SpeakingMode,
  SpeakingScenario,
  SpeakingTurn,
  TranscriptSegment,
  Zone,
} from '@/lib/types';
import {
  playJapaneseSpeech,
  startBrowserJapaneseRecognition,
  stopJapaneseSpeech,
  unlockJapaneseAudio,
  type BrowserRecognitionHandle,
} from '@/lib/speech/client-speech';
import {
  deleteRecording,
  listRecordings,
  saveRecording,
  type StoredRecording,
} from '@/lib/storage/recordings-idb';
import { useApp } from './app-context';

interface SpeakingWorkbenchProps {
  scenario: SpeakingScenario;
  zone: Zone;
  lessonId?: string | null;
  shadowingSegments?: TranscriptSegment[];
  instantPrompts?: InstantPrompt[];
  freeSpeakingPrompt?: {
    promptJa: string;
    promptZh: string;
    targetSecondsMin: number;
    targetSecondsMax: number;
  };
  defaultSubTab?: 'roleplay' | 'shadowing' | 'instant' | 'free';
  onRoleplayCompleted?: () => void;
}

export function SpeakingWorkbench({
  scenario,
  zone,
  lessonId = null,
  shadowingSegments = [],
  instantPrompts = [],
  freeSpeakingPrompt,
  defaultSubTab = 'roleplay',
  onRoleplayCompleted,
}: SpeakingWorkbenchProps) {
  const { profile, capabilities } = useApp();
  const [subTab, setSubTab] = useState<'roleplay' | 'shadowing' | 'instant' | 'free'>(defaultSubTab);

  // Roleplay state
  const [mode, setMode] = useState<SpeakingMode>(profile?.speakingDefaultMode || 'natural');
  const [correctionMode, setCorrectionMode] = useState<CorrectionMode>(
    profile?.correctionMode || 'end_of_session'
  );
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [turns, setTurns] = useState<SpeakingTurn[]>([]);
  const [guidedHints, setGuidedHints] = useState<string[]>(scenario.guidedKeywordsJa);
  const [draftJa, setDraftJa] = useState('');
  const [showTranslations, setShowTranslations] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [pendingRetryText, setPendingRetryText] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<SpeakingFeedback | null>(null);
  const [savedAlt, setSavedAlt] = useState<Record<string, boolean>>({});
  const [shouldWrapUp, setShouldWrapUp] = useState(false);

  // Voice recording + recognition state
  const [isRecording, setIsRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [recordings, setRecordings] = useState<StoredRecording[]>([]);
  const [shadowSpeed, setShadowSpeed] = useState(1.0);
  const [playingRecUrl, setPlayingRecUrl] = useState<string | null>(null);

  // Instant Response & Free Speaking
  const [instantIdx, setInstantIdx] = useState(0);
  const [revealInstantText, setRevealInstantText] = useState(false);
  const [instantReplyJa, setInstantReplyJa] = useState('');
  const [freeTextJa, setFreeTextJa] = useState('');
  const [freeTimerSec, setFreeTimerSec] = useState(0);
  const [freeTimerActive, setFreeTimerActive] = useState(false);
  const [freeFeedback, setFreeFeedback] = useState<SpeakingFeedback | null>(null);

  const recHandleRef = useRef<BrowserRecognitionHandle | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<BlobPart[]>([]);
  const recordingStartRef = useRef<number>(0);
  const lastAiFinishedAtRef = useRef<number>(Date.now());
  const sessionStartRef = useRef<number>(Date.now());

  const isJa = Boolean(profile?.immersionMode);

  useEffect(() => {
    listRecordings().then(setRecordings).catch(() => undefined);
    return () => {
      stopJapaneseSpeech();
      recHandleRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    setTurns([
      {
        id: 'turn-open',
        speaker: 'ai',
        textJa: scenario.openingLineJa,
        furiganaJa: scenario.openingLineFurigana,
        translationZh: scenario.openingLineZh,
        timestamp: new Date().toISOString(),
      },
    ]);
    setGuidedHints(scenario.guidedKeywordsJa);
    setSessionId(null);
    setFeedback(null);
    setAiNotice(null);
    setShouldWrapUp(false);
    sessionStartRef.current = Date.now();
  }, [scenario]);

  useEffect(() => {
    if (!freeTimerActive) return;
    const t = setInterval(() => setFreeTimerSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [freeTimerActive]);

  const startVoiceCapture = async (
    target: 'roleplay' | 'shadowing' | 'instant' | 'free',
    label: string
  ) => {
    setMicError(null);

    if (isRecording) {
      recHandleRef.current?.stop();
      recHandleRef.current = null;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setIsRecording(false);
      if (target === 'free') setFreeTimerActive(false);
      return;
    }

    // Always stop TTS playback first and pause briefly so iOS AVAudioSession cleanly switches to mic
    stopJapaneseSpeech();
    await new Promise((r) => setTimeout(r, 120));

    recordingStartRef.current = Date.now();
    if (target === 'free') {
      setFreeTimerSec(0);
      setFreeTimerActive(true);
    }

    // CRITICAL iOS FIX: NEVER open MediaRecorder and webkitSpeechRecognition simultaneously!
    // iOS only allows one active mic session at a time (fighting over mic causes "aborted").
    // - Use MediaRecorder ONLY for shadowing OR when server STT (Gemini/Whisper) is enabled.
    // - Otherwise use browser SpeechRecognition exclusively without MediaRecorder contention.
    const useMediaRecorder = target === 'shadowing' || Boolean(capabilities?.sttConfigured);

    if (useMediaRecorder) {
      try {
        if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const preferredMime =
            typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
              ? 'audio/mp4'
              : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
                ? 'audio/webm'
                : '';
          const mr = preferredMime
            ? new MediaRecorder(stream, { mimeType: preferredMime })
            : new MediaRecorder(stream);
          mediaChunksRef.current = [];
          mr.ondataavailable = (e) => {
            if (e.data.size > 0) mediaChunksRef.current.push(e.data);
          };
          mr.onstop = async () => {
            stream.getTracks().forEach((tr) => tr.stop());
            const durationSec = Math.max(1, Math.round((Date.now() - recordingStartRef.current) / 1000));
            const mimeType = mr.mimeType || preferredMime || 'audio/mp4';
            const blob = new Blob(mediaChunksRef.current, { type: mimeType });

            if (profile?.keepRecordings !== false && blob.size > 0) {
              const rec: StoredRecording = {
                id: `rec-${Date.now()}`,
                label,
                contextType:
                  target === 'shadowing'
                    ? 'shadowing'
                    : target === 'free'
                      ? 'free_speaking'
                      : 'speaking',
                createdAt: new Date().toISOString(),
                mimeType,
                durationSec,
                blob,
              };
              await saveRecording(rec).catch(() => undefined);
              listRecordings().then(setRecordings).catch(() => undefined);
            }

            if (capabilities?.sttConfigured && target !== 'shadowing' && blob.size > 0) {
              setTranscribing(true);
              const ext = mimeType.includes('mp4') ? 'm4a' : 'webm';
              const fd = new FormData();
              fd.append('audio', blob, `speech.${ext}`);
              fd.append('durationSeconds', String(durationSec));
              try {
                const sttRes = await fetch('/api/speech/stt', { method: 'POST', body: fd });
                const sttJson = await sttRes.json();
                if (sttJson.ok && sttJson.transcriptJa) {
                  if (target === 'roleplay') setDraftJa(sttJson.transcriptJa);
                  if (target === 'instant') setInstantReplyJa(sttJson.transcriptJa);
                  if (target === 'free') setFreeTextJa(sttJson.transcriptJa);
                } else if (sttJson.ok && !sttJson.transcriptJa) {
                  setMicError('未辨識到清晰日文語音，請再說一次或手動輸入。');
                } else if (!sttJson.ok) {
                  setMicError(sttJson.messageZh || '語音辨識失敗，請重試或手動輸入。');
                }
              } catch {
                setMicError('語音上傳辨識失敗，請檢查網路連線或手動輸入日文。');
              } finally {
                setTranscribing(false);
              }
            }
          };
          mediaRecorderRef.current = mr;
          mr.start();
          setIsRecording(true);
          return;
        }
      } catch {
        setMicError('無法取得麥克風權限，請在 iPhone 設定允許此 App 使用麥克風後重試，或直接輸入日文。');
        setFreeTimerActive(false);
        return;
      }
    }

    // Fallback path when no server STT is configured: browser Web Speech API exclusively (no mic conflict!)
    const handle = startBrowserJapaneseRecognition({
      onTranscript: (text) => {
        if (target === 'roleplay') setDraftJa(text);
        if (target === 'instant') setInstantReplyJa(text);
        if (target === 'free') setFreeTextJa(text);
      },
      onError: (msg) => {
        setMicError(msg);
        setIsRecording(false);
        if (target === 'free') setFreeTimerActive(false);
      },
      onEnd: () => {
        setIsRecording(false);
        if (target === 'free') setFreeTimerActive(false);
      },
    });
    if (handle) {
      recHandleRef.current = handle;
      setIsRecording(true);
    } else if (target === 'free') {
      setFreeTimerActive(false);
    }
  };

  const ensureRoleplaySession = async (): Promise<string | null> => {
    if (sessionId) return sessionId;
    const res = await fetch('/api/speaking/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lessonId,
        topicId: scenario.topicId,
        zone,
        practiceType: 'roleplay',
        mode,
        correctionMode,
        scenario,
        turns,
        status: 'in_progress',
      }),
    });
    if (res.ok) {
      const json = await res.json();
      const id = json.session?.id || null;
      setSessionId(id);
      return id;
    }
    return null;
  };

  const handleSendRoleplayTurn = async (overrideText?: string) => {
    const text = (typeof overrideText === 'string' ? overrideText : draftJa).trim();
    if (!text || aiBusy) return;
    // Unlock single iOS HTMLAudioElement synchronously on user tap so AI's voice reply
    // never hits NotAllowedError and falls back to Kyoko after the async LLM fetch.
    unlockJapaneseAudio();
    setAiBusy(true);
    setAiNotice(null);
    setPendingRetryText(null);

    const latencyMs = Math.max(0, Date.now() - lastAiFinishedAtRef.current);
    const sid = await ensureRoleplaySession();

    try {
      const res = await fetch('/api/speaking/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sid || undefined,
          scenario,
          zone,
          mode,
          correctionMode,
          turns,
          userTextJa: text,
          responseLatencyMs: latencyMs,
        }),
      });

      const json = await res.json();
      if (!json.ok) {
        setAiNotice(json.error || '無法取得即時 AI 回覆。');
        // Keep the unsent text in the input box AND offer 1-tap retry (never lose text or duplicate bubbles!)
        setPendingRetryText(text);
        setDraftJa(text);
        return;
      }

      setTurns((prev) => [...prev, json.userTurn, json.aiTurn]);
      setDraftJa('');
      setPendingRetryText(null);
      if (json.guidedHintKeywordsJa?.length > 0) {
        setGuidedHints(json.guidedHintKeywordsJa);
      }
      setShouldWrapUp(Boolean(json.shouldWrapUp));

      // Auto-speak AI response in natural Japanese voice
      playJapaneseSpeech({
        textJa: json.aiTurn.textJa,
        voiceHint: 'female_bright',
        speed: zone === 'zone3' || zone === 'zone4' ? 1.08 : 1.0,
        onEnd: () => {
          lastAiFinishedAtRef.current = Date.now();
        },
      });
    } catch {
      setAiNotice('網路連線異常，無法取得 AI 回覆。');
      setPendingRetryText(text);
      setDraftJa(text);
    } finally {
      setAiBusy(false);
    }
  };

  const handleRequestFeedback = async () => {
    setAiBusy(true);
    setAiNotice(null);
    const sid = await ensureRoleplaySession();
    const durationSeconds = Math.max(30, Math.round((Date.now() - sessionStartRef.current) / 1000));

    try {
      const res = await fetch('/api/speaking/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sid || undefined,
          practiceType: 'roleplay',
          zone,
          scenarioTitleZh: scenario.titleZh,
          userGoalZh: scenario.userGoalZh,
          expectedRegister: scenario.register,
          turns,
          durationSeconds,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        setAiNotice(json.error || '目前無法產生 AI 口說回饋。');
        return;
      }
      setFeedback(json.feedback);
      onRoleplayCompleted?.();
    } catch {
      setAiNotice('產生回饋時發生網路錯誤。');
    } finally {
      setAiBusy(false);
    }
  };

  const handleEvaluateFreeSpeaking = async () => {
    if (!freeTextJa.trim() || !freeSpeakingPrompt) return;
    setAiBusy(true);
    setAiNotice(null);
    try {
      const res = await fetch('/api/speaking/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          practiceType: 'free_speaking',
          zone,
          scenarioTitleZh: freeSpeakingPrompt.promptZh,
          userGoalZh: freeSpeakingPrompt.promptJa,
          expectedRegister: 'neutral',
          turns: [
            {
              id: 'free-u-1',
              speaker: 'user',
              textJa: freeTextJa.trim(),
              timestamp: new Date().toISOString(),
            },
          ],
          durationSeconds: Math.max(30, freeTimerSec),
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        setAiNotice(json.error);
        return;
      }
      setFreeFeedback(json.feedback);
    } finally {
      setAiBusy(false);
    }
  };

  const handleSaveRecommendedAlt = async (alt: {
    expressionJa: string;
    readingHiragana: string;
    meaningZh: string;
    usageNoteZh: string;
  }) => {
    const res = await fetch('/api/vocabulary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expressionJa: alt.expressionJa,
        readingHiragana: alt.readingHiragana,
        meaningZh: alt.meaningZh,
        exampleJa: alt.expressionJa,
        exampleReading: alt.readingHiragana,
        exampleZh: alt.meaningZh,
        contextNoteZh: alt.usageNoteZh,
        register: scenario.register,
        sourceType: 'daily_speaking',
        sourceLabel: scenario.titleZh,
      }),
    });
    if (res.ok) {
      setSavedAlt((prev) => ({ ...prev, [alt.expressionJa]: true }));
    }
  };

  const playStoredRecording = (rec: StoredRecording) => {
    if (playingRecUrl) URL.revokeObjectURL(playingRecUrl);
    const url = URL.createObjectURL(rec.blob);
    setPlayingRecUrl(url);
    const audio = new Audio(url);
    audio.play().catch(() => undefined);
  };

  const handleDeleteRecording = async (id: string) => {
    await deleteRecording(id);
    setRecordings((prev) => prev.filter((r) => r.id !== id));
  };

  const userTurnCount = turns.filter((t) => t.speaker === 'user').length;

  return (
    <div className="space-y-4">
      {/* Sub-mode Switcher */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'roleplay', labelZh: 'AI 情境口說', labelJa: 'ロールプレイ' },
          { id: 'shadowing', labelZh: '跟讀對照 (Shadowing)', labelJa: 'シャドーイング' },
          { id: 'instant', labelZh: '即時反應 (Instant)', labelJa: '瞬発応答' },
          { id: 'free', labelZh: '自由口說 (30–120秒)', labelJa: '自由スピーキング' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id as typeof subTab)}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition ${
              subTab === tab.id
                ? 'bg-sage-600 text-white'
                : 'bg-washi-200/80 dark:bg-sumi-700 text-sumi-700 dark:text-sumi-200 hover:bg-washi-300/60'
            }`}
          >
            {isJa ? tab.labelJa : tab.labelZh}
          </button>
        ))}
      </div>

      {/* Honest API limitation banner when LLM_API_KEY is missing */}
      {capabilities && !capabilities.llmConfigured && (subTab === 'roleplay' || subTab === 'free') && (
        <div className="rounded-2xl border border-clay-400/60 bg-clay-400/10 p-4 text-xs sm:text-sm flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-clay-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-sumi-800 dark:text-washi-100">
              尚未設定 LLM_API_KEY：動態 AI 對話回覆與個人化回饋已安全停用
            </p>
            <p className="text-sumi-600 dark:text-sumi-300">
              本系統絕不以假對話冒充即時 AI。您現在仍可練習麥克風日文語音輸入、播放開場日文語音、跟讀錄音對照與即時反應練習；於 <code>.env.local</code> 填入 <code>LLM_API_KEY</code> 後即可啟用完整多回合 AI 對話與深度回饋。
            </p>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: AI ROLEPLAY ==================== */}
      {subTab === 'roleplay' && (
        <div className="space-y-4">
          <div className="card-surface p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs text-sage-700 dark:text-sage-300 font-medium">
                  AI 角色：{scenario.aiRoleJa}（{scenario.register}）
                </div>
                <h3 className="text-base font-semibold mt-0.5 jp-text">{scenario.titleJa}</h3>
                {!isJa && <p className="text-xs text-sumi-500 mt-0.5">任務目標：{scenario.userGoalZh}</p>}
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <select
                  aria-label="對話模式"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as SpeakingMode)}
                  className="rounded-lg border border-washi-300 dark:border-sumi-600 bg-white dark:bg-sumi-900 px-2.5 py-1.5"
                >
                  <option value="guided">Guided（關鍵字提示）</option>
                  <option value="natural">Natural（自然對話・預設）</option>
                  <option value="challenge">Challenge（快語速・臨時變化）</option>
                </select>
                <select
                  aria-label="糾正時機"
                  value={correctionMode}
                  onChange={(e) => setCorrectionMode(e.target.value as CorrectionMode)}
                  className="rounded-lg border border-washi-300 dark:border-sumi-600 bg-white dark:bg-sumi-900 px-2.5 py-1.5"
                >
                  <option value="end_of_session">結束後集中回饋（預設）</option>
                  <option value="immediate">每輪即時提示修正</option>
                </select>
              </div>
            </div>

            {mode === 'guided' && guidedHints.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-washi-300/60 dark:border-sumi-700 text-xs">
                <span className="text-sumi-400">可用關鍵詞（非整句照念）：</span>
                {guidedHints.map((kw) => (
                  <span
                    key={kw}
                    className="px-2.5 py-1 rounded-full bg-sage-50 dark:bg-sage-700/30 text-sage-700 dark:text-sage-200 jp-text"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Dialogue Thread */}
          <div className="card-surface p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-sumi-400">
              <span>
                進度：{userTurnCount} / {scenario.targetTurns} 回合
              </span>
              <button
                type="button"
                onClick={() => setShowTranslations((v) => !v)}
                className="hover:text-sumi-700 dark:hover:text-washi-100 underline"
              >
                {showTranslations ? '隱藏中文輔助' : '按需顯示中文輔助'}
              </button>
            </div>

            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`flex ${turn.speaker === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm space-y-1.5 ${
                      turn.speaker === 'user'
                        ? 'bg-sage-600 text-white'
                        : 'bg-washi-200/70 dark:bg-sumi-700 text-sumi-800 dark:text-washi-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="jp-text leading-relaxed">{turn.textJa}</p>
                      {turn.speaker === 'ai' && (
                        <button
                          type="button"
                          onClick={() =>
                            playJapaneseSpeech({ textJa: turn.textJa, voiceHint: 'female_bright' })
                          }
                          className="p-1 rounded-lg hover:bg-washi-300/60 dark:hover:bg-sumi-600 shrink-0"
                          title="播放日文語音"
                        >
                          <Volume2 className="w-4 h-4 text-sage-600 dark:text-sage-300" />
                        </button>
                      )}
                    </div>
                    {showTranslations && turn.translationZh && (
                      <p className="text-xs opacity-75 border-t border-black/10 dark:border-white/10 pt-1">
                        {turn.translationZh}
                      </p>
                    )}
                    {turn.immediateNoteZh && (
                      <p className="text-xs rounded-lg bg-clay-400/15 text-clay-500 dark:text-clay-400 px-2.5 py-1.5">
                        即時提示：{turn.immediateNoteZh}
                      </p>
                    )}
                    {typeof turn.responseLatencyMs === 'number' && turn.responseLatencyMs > 0 && (
                      <p className="text-[10px] opacity-70">
                        啟動時間參考：{(turn.responseLatencyMs / 1000).toFixed(1)} 秒（含麥克風與系統延遲，非能力分數）
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {aiNotice && (
              <div className="rounded-xl bg-clay-400/10 border border-clay-400/50 px-3.5 py-2.5 text-xs text-clay-500 flex flex-wrap items-center justify-between gap-2">
                <span>{aiNotice}</span>
                {pendingRetryText && (
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleSendRoleplayTurn(pendingRetryText)}
                    className="btn-primary text-xs px-3 py-1.5 shrink-0"
                  >
                    一鍵重試送出
                  </button>
                )}
              </div>
            )}
            {micError && (
              <div className="rounded-xl bg-clay-400/10 border border-clay-400/50 px-3.5 py-2.5 text-xs text-clay-500">
                {micError}
              </div>
            )}

            {/* Voice + Text Input Controls */}
            <div className="pt-2 border-t border-washi-300/70 dark:border-sumi-700 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={transcribing}
                  onClick={() => startVoiceCapture('roleplay', `情境口說：${scenario.titleZh}`)}
                  className={isRecording ? 'btn-primary bg-clay-500 hover:bg-clay-500' : 'btn-primary'}
                >
                  {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>
                    {transcribing
                      ? 'AI 辨識日文語音中…'
                      : isRecording
                        ? '停止錄音並辨識'
                        : '按住／點擊說日文'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={aiBusy || userTurnCount === 0}
                  onClick={handleRequestFeedback}
                  className="btn-secondary"
                >
                  <Check className="w-4 h-4" />
                  <span>{shouldWrapUp ? '結束對話並取得個人化回饋（建議）' : '結束並取得 AI 回饋'}</span>
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={draftJa}
                  onChange={(e) => setDraftJa(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendRoleplayTurn();
                    }
                  }}
                  placeholder="語音辨識結果會顯示在此（亦可手動微調或輸入日文回答）"
                  className="input-field jp-text"
                />
                <button
                  type="button"
                  disabled={aiBusy || !draftJa.trim()}
                  onClick={() => handleSendRoleplayTurn()}
                  className="btn-primary shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>{aiBusy ? '回覆中…' : '送出'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Structured Speaking Feedback */}
          {feedback && (
            <FeedbackPanel
              feedback={feedback}
              savedAlt={savedAlt}
              onSaveAlt={handleSaveRecommendedAlt}
            />
          )}
        </div>
      )}

      {/* ==================== TAB 2: SHADOWING ==================== */}
      {subTab === 'shadowing' && (
        <div className="card-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">跟讀訓練（Shadowing）與錄音對照</h3>
              <p className="text-xs text-sumi-500 mt-0.5">
                先播原音再立即跟讀，錄下自己的聲音與原音比對節奏、連音與省略。
              </p>
            </div>
            <label className="text-xs flex items-center gap-1.5">
              <span>語速</span>
              <select
                value={shadowSpeed}
                onChange={(e) => setShadowSpeed(Number(e.target.value))}
                className="rounded-lg border border-washi-300 dark:border-sumi-600 bg-white dark:bg-sumi-900 px-2 py-1"
              >
                <option value={0.8}>0.8x</option>
                <option value={0.9}>0.9x</option>
                <option value={1.0}>1.0x</option>
                <option value={1.1}>1.1x</option>
              </select>
            </label>
          </div>

          {shadowingSegments.length === 0 ? (
            <p className="text-sm text-sumi-500">請從今日課程或自然聽力選取對話段落進行跟讀。</p>
          ) : (
            <div className="space-y-2.5">
              {shadowingSegments.map((seg, i) => (
                <div
                  key={seg.id}
                  className="rounded-xl border border-washi-300/80 dark:border-sumi-700 p-3.5 space-y-2"
                >
                  <p className="text-sm jp-text">{seg.textJa}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        playJapaneseSpeech({
                          textJa: seg.textJa,
                          voiceHint: seg.voiceHint,
                          speed: shadowSpeed,
                        })
                      }
                      className="btn-secondary text-xs py-1.5"
                    >
                      <Volume2 className="w-3.5 h-3.5" /> 播放原音
                    </button>
                    <button
                      type="button"
                      onClick={() => startVoiceCapture('shadowing', `跟讀第 ${i + 1} 句`)}
                      className={
                        isRecording
                          ? 'btn-primary bg-clay-500 hover:bg-clay-500 text-xs py-1.5'
                          : 'btn-primary text-xs py-1.5'
                      }
                    >
                      {isRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{isRecording ? '停止錄音' : '錄下我的跟讀'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {recordings.length > 0 && (
            <div className="pt-3 border-t border-washi-300/70 dark:border-sumi-700 space-y-2">
              <h4 className="text-xs font-semibold text-sumi-500">
                本機錄音比對列表（儲存在瀏覽器 IndexedDB，可隨時個別刪除）
              </h4>
              {recordings.slice(0, 8).map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-washi-100 dark:bg-sumi-900/60 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-medium">{rec.label}</div>
                    <div className="text-sumi-400">
                      {rec.durationSec} 秒 · {new Date(rec.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => playStoredRecording(rec)}
                      className="btn-ghost text-xs py-1 px-2"
                    >
                      <Play className="w-3.5 h-3.5" /> 播放
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRecording(rec.id)}
                      className="btn-ghost text-clay-500 text-xs py-1 px-2"
                      title="刪除此錄音"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: INSTANT RESPONSE ==================== */}
      {subTab === 'instant' && (
        <div className="card-surface p-5 space-y-4">
          <h3 className="text-sm font-semibold">即時反應訓練（不看文字，聽完直接用日文答）</h3>
          {instantPrompts.length === 0 ? (
            <p className="text-sm text-sumi-500">目前無即時反應題組。</p>
          ) : (
            (() => {
              const cur = instantPrompts[instantIdx % instantPrompts.length];
              return (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-sumi-500">
                      題目 {(instantIdx % instantPrompts.length) + 1} / {instantPrompts.length}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => playJapaneseSpeech({ textJa: cur.promptJa, speed: 1.0 })}
                        className="btn-primary text-xs"
                      >
                        <Volume2 className="w-4 h-4" /> 播放日文提問（無字幕）
                      </button>
                      <button
                        type="button"
                        onClick={() => setRevealInstantText((v) => !v)}
                        className="btn-secondary text-xs"
                      >
                        {revealInstantText ? '隱藏提問文字' : '查看提問與自然參考'}
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-sumi-500">目標：{cur.intentZh}</p>

                  {revealInstantText && (
                    <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3.5 space-y-1.5">
                      <p className="text-sm font-medium jp-text">{cur.promptJa}</p>
                      <p className="text-xs text-sumi-500">自然回應範例（僅供參考，不需背誦）：</p>
                      {cur.sampleNaturalRepliesJa.map((r, i) => (
                        <p key={i} className="text-xs jp-text text-sage-700 dark:text-sage-300">
                          ・{r}
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => startVoiceCapture('instant', '即時反應回答')}
                      className={isRecording ? 'btn-primary bg-clay-500 hover:bg-clay-500' : 'btn-secondary'}
                    >
                      {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      <span>{isRecording ? '停止收音' : '直接開口回答'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInstantIdx((i) => i + 1);
                        setRevealInstantText(false);
                        setInstantReplyJa('');
                      }}
                      className="btn-ghost"
                    >
                      下一題 →
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    value={instantReplyJa}
                    onChange={(e) => setInstantReplyJa(e.target.value)}
                    placeholder="您的即時回答逐字稿…"
                    className="input-field jp-text"
                  />
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* ==================== TAB 4: FREE SPEAKING (30-120s) ==================== */}
      {subTab === 'free' && (
        <div className="card-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">自由口說訓練（30–120 秒）</h3>
            <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-washi-200 dark:bg-sumi-700">
              計時：{Math.floor(freeTimerSec / 60)}:{String(freeTimerSec % 60).padStart(2, '0')}
            </span>
          </div>

          {freeSpeakingPrompt ? (
            <div className="space-y-1">
              <p className="text-sm font-medium jp-text">{freeSpeakingPrompt.promptJa}</p>
              <p className="text-xs text-sumi-500">{freeSpeakingPrompt.promptZh}</p>
            </div>
          ) : (
            <p className="text-sm jp-text">
              今日あった出来事や、最近気になっている話題について30秒〜2分ほど自由に日本語で話してみてください。
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => startVoiceCapture('free', '自由口說錄音')}
              className={isRecording ? 'btn-primary bg-clay-500 hover:bg-clay-500' : 'btn-primary'}
            >
              {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{isRecording ? '結束自由口說' : '開始錄音並自由說日文'}</span>
            </button>
            <button
              type="button"
              disabled={aiBusy || !freeTextJa.trim()}
              onClick={handleEvaluateFreeSpeaking}
              className="btn-secondary"
            >
              取得自然表達優化建議
            </button>
          </div>

          <textarea
            rows={4}
            value={freeTextJa}
            onChange={(e) => setFreeTextJa(e.target.value)}
            placeholder="語音辨識逐字稿會顯示在這裡（無外部 STT 時可搭配瀏覽器語音辨識或補字）"
            className="input-field jp-text"
          />

          {freeFeedback && (
            <FeedbackPanel
              feedback={freeFeedback}
              savedAlt={savedAlt}
              onSaveAlt={handleSaveRecommendedAlt}
            />
          )}
        </div>
      )}
    </div>
  );
}

function FeedbackPanel({
  feedback,
  savedAlt,
  onSaveAlt,
}: {
  feedback: SpeakingFeedback;
  savedAlt: Record<string, boolean>;
  onSaveAlt: (alt: {
    expressionJa: string;
    readingHiragana: string;
    meaningZh: string;
    usageNoteZh: string;
  }) => void;
}) {
  return (
    <div className="card-surface p-5 space-y-4 border-sage-400/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-base font-semibold">個人化口說回饋分析</h4>
        <span
          className={`px-3 py-1 rounded-full text-xs font-medium ${
            feedback.taskCompleted
              ? 'bg-sage-100 dark:bg-sage-700/40 text-sage-700 dark:text-sage-200'
              : 'bg-clay-400/20 text-clay-500'
          }`}
        >
          {feedback.taskCompleted ? '溝通任務已完成' : '溝通任務部分未完成'}
        </span>
      </div>

      <div className="grid sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3 space-y-1">
          <div className="font-semibold">任務與情境適切度</div>
          <p className="text-sumi-600 dark:text-sumi-300">{feedback.taskCompletionNoteZh}</p>
          <p className="text-sumi-500">{feedback.situationalFitZh}</p>
        </div>
        <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3 space-y-1">
          <div className="font-semibold">語體（敬語／普通體）與句型多樣性</div>
          <p className="text-sumi-600 dark:text-sumi-300">{feedback.registerAssessmentZh}</p>
          <p className="text-sumi-500">{feedback.simplePatternOveruseZh}</p>
        </div>
      </div>

      {feedback.trueErrors.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-clay-500">1. 真正的文法或用字錯誤（已自動計入弱點追蹤）</div>
          {feedback.trueErrors.map((e, i) => (
            <div key={i} className="rounded-xl border border-clay-400/40 bg-clay-400/5 p-3 text-xs space-y-1">
              <div className="line-through text-sumi-500 jp-text">{e.originalJa}</div>
              <div className="font-medium text-sage-700 dark:text-sage-300 jp-text">→ {e.correctedJa}</div>
              <div className="text-sumi-600 dark:text-sumi-300">{e.issueZh}</div>
            </div>
          ))}
        </div>
      )}

      {feedback.unnaturalButValid.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-indigojp-500">2. 語意可懂但較不自然的說法</div>
          {feedback.unnaturalButValid.map((u, i) => (
            <div key={i} className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3 text-xs space-y-1">
              <div className="text-sumi-500 jp-text">原句：{u.originalJa}</div>
              <div className="font-medium jp-text">更自然：{u.naturalJa}</div>
              <div className="text-sumi-600 dark:text-sumi-300">{u.reasonZh}</div>
            </div>
          ))}
        </div>
      )}

      {feedback.validPersonalExpressions.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-sage-700 dark:text-sage-300">
            3. 完全正確且自然的個人表達
          </div>
          {feedback.validPersonalExpressions.map((v, i) => (
            <div key={i} className="text-xs text-sumi-600 dark:text-sumi-300">
              ・<span className="jp-text font-medium">{v.expressionJa}</span>：{v.praiseZh}
            </div>
          ))}
        </div>
      )}

      {feedback.recommendedAlternatives.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold">值得學習的替代表達</div>
          {feedback.recommendedAlternatives.map((alt) => (
            <div
              key={alt.expressionJa}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-washi-300/80 dark:border-sumi-700 p-3 text-xs"
            >
              <div>
                <div className="font-semibold jp-text text-sm">{alt.expressionJa}</div>
                <div className="text-sumi-500">
                  {alt.readingHiragana} · {alt.meaningZh}
                </div>
                <div className="text-sumi-600 dark:text-sumi-300 mt-0.5">{alt.usageNoteZh}</div>
              </div>
              <button
                type="button"
                disabled={savedAlt[alt.expressionJa]}
                onClick={() => onSaveAlt(alt)}
                className="btn-secondary text-xs py-1.5"
              >
                {savedAlt[alt.expressionJa] ? <Check className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                <span>{savedAlt[alt.expressionJa] ? '已儲存' : '加入複習'}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {feedback.sentencesToPractice.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-semibold">建議出聲重練的句子</div>
          {feedback.sentencesToPractice.map((s, i) => (
            <div key={i} className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => playJapaneseSpeech({ textJa: s.sentenceJa })}
                className="p-1 rounded-md hover:bg-washi-200 dark:hover:bg-sumi-700"
              >
                <Volume2 className="w-3.5 h-3.5 text-sage-600" />
              </button>
              <span className="jp-text font-medium">{s.sentenceJa}</span>
              <span className="text-sumi-500">（{s.meaningZh}）</span>
            </div>
          ))}
        </div>
      )}

      <p className="text-[11px] text-sumi-400 border-t border-washi-300/60 dark:border-sumi-700 pt-2">
        {feedback.pronunciationNoticeZh}
      </p>
    </div>
  );
}
