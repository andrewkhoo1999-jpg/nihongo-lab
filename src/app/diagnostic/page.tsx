'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Mic,
  Pause,
  Play,
  SkipForward,
  Square,
  Volume2,
} from 'lucide-react';
import type { DiagnosticTask } from '@/lib/curriculum/diagnostic-bank';
import {
  playJapaneseSpeech,
  startBrowserJapaneseRecognition,
  stopJapaneseSpeech,
  type BrowserRecognitionHandle,
} from '@/lib/speech/client-speech';
import { useApp } from '@/components/app-context';
import type { SkillBaselines, Zone } from '@/lib/types';

export default function DiagnosticPage() {
  const { refreshAppState } = useApp();
  const [tasks, setTasks] = useState<DiagnosticTask[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [answers, setAnswers] = useState<
    Record<
      string,
      {
        selectedIndex?: number;
        selfRatingPct?: number;
        spokenTextJa?: string;
      }
    >
  >({});
  const [isPlaying, setIsPlaying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    baselines: SkillBaselines;
    recommendedPrimaryZone: Zone;
    reinforcementZone: Zone;
    challengeZone: Zone;
    summaryZh: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const recRef = useRef<BrowserRecognitionHandle | null>(null);

  useEffect(() => {
    fetch('/api/diagnostic', { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => {
        setTasks(json.tasks || []);
        if (json.attempt) {
          setAnswers(json.attempt.answers || {});
          if (json.attempt.status === 'in_progress') {
            setStepIdx(Math.min(json.attempt.currentStep || 0, (json.tasks?.length || 1) - 1));
          }
          if (json.attempt.status === 'completed' && json.attempt.results) {
            setResult(json.attempt.results);
          }
        }
      })
      .catch(() => undefined);

    return () => {
      stopJapaneseSpeech();
      recRef.current?.stop();
    };
  }, []);

  const currentTask = tasks[stepIdx];
  const currentAns = currentTask ? answers[currentTask.id] || { selfRatingPct: 60 } : {};

  const updateCurrentAns = (patch: Partial<{ selectedIndex: number; selfRatingPct: number; spokenTextJa: string }>) => {
    if (!currentTask) return;
    setAnswers((prev) => ({
      ...prev,
      [currentTask.id]: {
        selfRatingPct: 60,
        ...(prev[currentTask.id] || {}),
        ...patch,
      },
    }));
  };

  const handlePlayTaskAudio = () => {
    if (!currentTask?.audioJa) return;
    if (isPlaying) {
      stopJapaneseSpeech();
      setIsPlaying(false);
      return;
    }
    setIsPlaying(true);
    playJapaneseSpeech({
      textJa: currentTask.audioJa,
      voiceHint: currentTask.speakerHint,
      speed: currentTask.speechRate ?? 1.0,
      onEnd: () => setIsPlaying(false),
      onError: () => setIsPlaying(false),
    });
  };

  const toggleMic = () => {
    if (isRecording) {
      recRef.current?.stop();
      setIsRecording(false);
      return;
    }
    setMicError(null);
    const handle = startBrowserJapaneseRecognition({
      onTranscript: (text) => updateCurrentAns({ spokenTextJa: text }),
      onError: (msg) => {
        setMicError(msg);
        setIsRecording(false);
      },
      onEnd: () => setIsRecording(false),
    });
    if (handle) {
      recRef.current = handle;
      setIsRecording(true);
    }
  };

  const handleSaveProgress = async (nextIdx: number) => {
    await fetch('/api/diagnostic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save_progress',
        currentStep: nextIdx,
        answers,
      }),
    });
    setNotice('已儲存目前診斷進度，您可隨時退出並稍後繼續。');
    await refreshAppState();
  };

  const handleSkip = async () => {
    await fetch('/api/diagnostic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'skip' }),
    });
    await refreshAppState();
    setNotice('已略過診斷，系統將先以 Zone 2 Normal Native 啟動日常學習。');
  };

  const handleComplete = async () => {
    setSubmitting(true);
    stopJapaneseSpeech();
    try {
      const res = await fetch('/api/diagnostic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'complete',
          answers,
        }),
      });
      const json = await res.json();
      if (json.ok && json.results) {
        setResult(json.results);
        await refreshAppState();
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    const skillLabels: Record<keyof SkillBaselines, string> = {
      naturalListening: '自然日文聽力',
      fastSpokenListening: '快速口語與省略',
      longSentenceConditionals: '長句與條件關係',
      colloquialIdioms: '口語慣用與委婉語氣',
      grammarGaps: '口語文法與授受縮約',
      vocabReadingVsAudio: '詞彙聽覺即時辨識',
      instantSpokenResponse: '即時口頭回答',
      freeNarration: '自由口頭敘述',
      roleplayCommunication: '真實情境角色扮演',
    };
    return (
      <div className="space-y-5">
        <div className="card-surface p-6 space-y-4">
          <div className="flex items-center gap-2 text-sage-700 dark:text-sage-300 font-semibold">
            <Check className="w-5 h-5" />
            <span>初始能力診斷完成</span>
          </div>
          <p className="text-sm text-sumi-700 dark:text-washi-100 leading-relaxed">
            {result.summaryZh}
          </p>
          <div className="grid sm:grid-cols-3 gap-3 text-sm">
            <div className="rounded-xl bg-sage-50 dark:bg-sage-700/20 p-3.5">
              <div className="text-xs text-sumi-500">主要起始 Zone</div>
              <div className="text-lg font-semibold mt-0.5">
                {result.recommendedPrimaryZone.toUpperCase()}
              </div>
            </div>
            <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3.5">
              <div className="text-xs text-sumi-500">補強內容 Zone</div>
              <div className="text-lg font-semibold mt-0.5">
                {result.reinforcementZone.toUpperCase()}
              </div>
            </div>
            <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3.5">
              <div className="text-xs text-sumi-500">進階挑戰 Zone</div>
              <div className="text-lg font-semibold mt-0.5">
                {result.challengeZone.toUpperCase()}
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-2.5 pt-2">
            {(Object.keys(skillLabels) as Array<keyof SkillBaselines>).map((k) => (
              <div
                key={k}
                className="rounded-xl border border-washi-300/80 dark:border-sumi-700 px-3.5 py-2.5 flex items-center justify-between text-xs"
              >
                <span>{skillLabels[k]}</span>
                <span className="font-semibold">
                  {result.baselines[k] !== null ? `${result.baselines[k]} 分` : '未測'}
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/" className="btn-primary">
              返回首頁開始今日課程
            </Link>
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setStepIdx(0);
              }}
              className="btn-secondary"
            >
              重新檢視／補測診斷題目
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">初始能力診斷（9 項核心實測）</h1>
          <p className="text-xs text-sumi-500 mt-1">
            預估 20–30 分鐘，可隨時分段儲存或略過。聽力項目不會提前顯示逐字稿，且不直接以 JLPT N2 分數取代口說評估。
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleSaveProgress(stepIdx)}
            className="btn-secondary text-xs"
          >
            暫存進度
          </button>
          <button type="button" onClick={handleSkip} className="btn-ghost text-xs">
            <SkipForward className="w-3.5 h-3.5" /> 略過（先從 Zone 2 開始）
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl bg-sage-50 dark:bg-sage-700/20 border border-sage-400/50 px-4 py-2.5 text-xs text-sage-700 dark:text-sage-200">
          {notice}
        </div>
      )}

      {/* Progress Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {tasks.map((t, i) => {
          const answered = Boolean(
            answers[t.id]?.selectedIndex !== undefined ||
              (answers[t.id]?.spokenTextJa && answers[t.id]?.spokenTextJa!.trim().length > 0)
          );
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                stopJapaneseSpeech();
                setStepIdx(i);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs shrink-0 border transition ${
                i === stepIdx
                  ? 'bg-sage-600 text-white border-sage-600'
                  : answered
                    ? 'bg-sage-100 dark:bg-sage-700/30 border-sage-300 dark:border-sage-600'
                    : 'border-washi-300 dark:border-sumi-700'
              }`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>

      {currentTask && (
        <div className="card-surface p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs px-2.5 py-1 rounded-full bg-sage-100 dark:bg-sage-700/40 text-sage-700 dark:text-sage-200 font-medium">
              第 {currentTask.stepNumber} / {tasks.length} 項 · {currentTask.zone.toUpperCase()}
            </span>
            <span className="text-xs text-sumi-400">{currentTask.titleJa}</span>
          </div>

          <div>
            <h2 className="text-lg font-semibold">{currentTask.titleZh}</h2>
            <p className="text-xs text-sumi-500 mt-1">{currentTask.instructionsZh}</p>
          </div>

          {currentTask.audioJa && (
            <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-4 flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={handlePlayTaskAudio} className="btn-primary">
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{isPlaying ? '停止播放' : '播放日文音訊（不顯示逐字稿）'}</span>
              </button>
              <span className="text-xs text-sumi-500 flex items-center gap-1">
                <Volume2 className="w-3.5 h-3.5" /> 合成語音測驗音檔
              </span>
            </div>
          )}

          {currentTask.promptJa && (
            <div className="rounded-xl border border-sage-300/60 bg-sage-50/50 dark:bg-sage-700/15 p-4 text-sm jp-text">
              {currentTask.promptJa}
            </div>
          )}

          <div className="space-y-3">
            <p className="text-sm font-medium">{currentTask.questionZh}</p>

            {currentTask.options ? (
              <div className="space-y-2">
                {currentTask.options.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => updateCurrentAns({ selectedIndex: idx })}
                    className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition ${
                      currentAns.selectedIndex === idx
                        ? 'border-sage-600 bg-sage-50 dark:bg-sage-700/30 font-medium'
                        : 'border-washi-300 dark:border-sumi-600 hover:bg-washi-200/50'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={toggleMic}
                  className={isRecording ? 'btn-primary bg-clay-500 hover:bg-clay-500' : 'btn-secondary'}
                >
                  {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{isRecording ? '停止收音' : '使用麥克風直接用日文回答'}</span>
                </button>
                {micError && <p className="text-xs text-clay-500">{micError}</p>}
                <textarea
                  rows={3}
                  value={currentAns.spokenTextJa || ''}
                  onChange={(e) => updateCurrentAns({ spokenTextJa: e.target.value })}
                  placeholder="日文口說辨識結果（或您當下能直接說出的日文句子）"
                  className="input-field jp-text"
                />
              </div>
            )}
          </div>

          {/* Blind Self-rating slider */}
          <div className="space-y-1.5 pt-2 border-t border-washi-300/70 dark:border-sumi-700">
            <div className="flex justify-between text-xs">
              <span>這題的即時理解／表達順暢度自評（避免靠猜題高估）</span>
              <span className="font-semibold text-sage-600">{currentAns.selfRatingPct ?? 60}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={currentAns.selfRatingPct ?? 60}
              onChange={(e) => updateCurrentAns({ selfRatingPct: Number(e.target.value) })}
              className="w-full accent-sage-600"
            />
          </div>

          {/* Allow revealing transcript ONLY after answering */}
          {currentTask.revealTranscriptJa && currentAns.selectedIndex !== undefined && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() =>
                  setRevealedIds((p) => ({ ...p, [currentTask.id]: !p[currentTask.id] }))
                }
                className="text-xs text-sage-600 underline"
              >
                {revealedIds[currentTask.id] ? '隱藏逐字稿' : '作答後查看原句逐字稿'}
              </button>
              {revealedIds[currentTask.id] && (
                <div className="mt-2 rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3 text-xs space-y-1">
                  <p className="jp-text">{currentTask.revealTranscriptJa}</p>
                  <p className="text-sumi-500">{currentTask.revealTranslationZh}</p>
                </div>
              )}
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between pt-3 border-t border-washi-300/70 dark:border-sumi-700">
            <button
              type="button"
              disabled={stepIdx === 0}
              onClick={() => {
                stopJapaneseSpeech();
                setStepIdx((i) => Math.max(0, i - 1));
              }}
              className="btn-secondary"
            >
              上一題
            </button>

            {stepIdx < tasks.length - 1 ? (
              <button
                type="button"
                onClick={() => {
                  stopJapaneseSpeech();
                  const next = stepIdx + 1;
                  setStepIdx(next);
                  handleSaveProgress(next);
                }}
                className="btn-primary"
              >
                儲存並前往下一題
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={handleComplete}
                className="btn-primary px-6"
              >
                <Check className="w-4 h-4" />
                <span>{submitting ? '計算基準中…' : '完成診斷並建立個人起點'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
