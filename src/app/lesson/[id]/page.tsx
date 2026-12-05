'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  BookmarkPlus,
  Check,
  PauseCircle,
  Volume2,
} from 'lucide-react';
import type { DailyLessonRecord } from '@/lib/db/repositories';
import { ListeningWorkbench } from '@/components/listening-workbench';
import { SpeakingWorkbench } from '@/components/speaking-workbench';
import { playJapaneseSpeech } from '@/lib/speech/client-speech';
import { useApp } from '@/components/app-context';
import type { VocabItem } from '@/lib/types';

const MODULE_ORDER = [
  { id: 'listening', label: '1. 自然聽力' },
  { id: 'vocabulary', label: '2. 詞彙句型解析' },
  { id: 'shadowing', label: '3. 跟讀與即時反應' },
  { id: 'speaking', label: '4. AI 情境口說' },
  { id: 'review', label: '5. 個人弱點複習' },
] as const;

type ModuleKey = (typeof MODULE_ORDER)[number]['id'];

export default function DailyLessonPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useApp();

  const [lesson, setLesson] = useState<DailyLessonRecord | null>(null);
  const [activeMod, setActiveMod] = useState<ModuleKey>('listening');
  const [completedMods, setCompletedMods] = useState<string[]>([]);
  const [dueVocab, setDueVocab] = useState<VocabItem[]>([]);
  const [savedVocabMap, setSavedVocabMap] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [pauseMsg, setPauseMsg] = useState<string | null>(null);

  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    if (!params?.id) return;
    Promise.all([
      fetch(`/api/lessons/${params.id}`, { cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/vocabulary', { cache: 'no-store' }).then((r) => r.json()),
    ])
      .then(([lJson, vJson]) => {
        if (lJson.lesson) {
          setLesson(lJson.lesson);
          setActiveMod(lJson.lesson.currentModule || 'listening');
          setCompletedMods(lJson.lesson.completedModules || []);
        }
        if (vJson.items) {
          setDueVocab(vJson.items.slice(0, 5));
        }
      })
      .finally(() => setLoading(false));
  }, [params?.id]);

  const persistProgress = async (
    nextMod: ModuleKey,
    nextCompleted: string[],
    nextStatus: 'in_progress' | 'paused' | 'completed' = 'in_progress'
  ) => {
    if (!lesson) return;
    const delta = Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000));
    startedAtRef.current = Date.now();
    const res = await fetch(`/api/lessons/${lesson.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: nextStatus,
        currentModule: nextMod,
        completedModules: nextCompleted,
        elapsedSeconds: (lesson.elapsedSeconds || 0) + delta,
        logDeltaSeconds: delta,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      if (json.lesson) setLesson(json.lesson);
    }
  };

  const markModuleDoneAndMove = async (mod: ModuleKey, nextMod?: ModuleKey) => {
    const nextCompleted = completedMods.includes(mod) ? completedMods : [...completedMods, mod];
    setCompletedMods(nextCompleted);
    const allDone = nextCompleted.length >= MODULE_ORDER.length;
    const targetMod = nextMod || mod;
    setActiveMod(targetMod);
    await persistProgress(targetMod, nextCompleted, allDone ? 'completed' : 'in_progress');
  };

  const handlePauseAndExit = async () => {
    await persistProgress(activeMod, completedMods, 'paused');
    setPauseMsg('已儲存本堂課進度與停留模組，下次可從首頁一鍵續學。');
    setTimeout(() => router.push('/'), 800);
  };

  if (loading) {
    return <div className="card-surface p-6 text-sm text-sumi-500">載入今日課程中…</div>;
  }

  if (!lesson) {
    return (
      <div className="card-surface p-6 space-y-3">
        <p className="text-sm">找不到此課程紀錄。</p>
        <Link href="/" className="btn-primary">
          返回首頁
        </Link>
      </div>
    );
  }

  const { content } = lesson;

  return (
    <div className="space-y-5">
      {/* Lesson Top Banner */}
      <div className="card-surface p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-xs text-sage-700 dark:text-sage-300 font-medium">
              今日主題課 · {lesson.durationMinutes} 分鐘 · {lesson.zone.toUpperCase()}
            </div>
            <h1 className="text-xl font-semibold jp-text mt-0.5">{content.themeTitleJa}</h1>
            <p className="text-xs text-sumi-500 mt-0.5">
              {content.themeTitleZh} — {content.allocation.rationaleZh}
            </p>
          </div>
          <button type="button" onClick={handlePauseAndExit} className="btn-secondary text-xs">
            <PauseCircle className="w-4 h-4" />
            <span>暫停並稍後繼續</span>
          </button>
        </div>

        <p className="text-[11px] text-sumi-400">{content.generationNoteZh}</p>

        {pauseMsg && (
          <div className="rounded-xl bg-sage-50 dark:bg-sage-700/20 px-3 py-2 text-xs text-sage-700 dark:text-sage-200">
            {pauseMsg}
          </div>
        )}

        {/* 5-Module Connected Stepper */}
        <div className="flex gap-1.5 overflow-x-auto pt-1">
          {MODULE_ORDER.map((m) => {
            const done = completedMods.includes(m.id);
            const active = activeMod === m.id;
            const mins = content.allocation[m.id];
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setActiveMod(m.id);
                  persistProgress(m.id, completedMods, 'in_progress');
                }}
                className={`px-3 py-2 rounded-xl text-xs whitespace-nowrap border flex items-center gap-1.5 transition ${
                  active
                    ? 'bg-sage-600 text-white border-sage-600 font-medium'
                    : done
                      ? 'bg-sage-50 dark:bg-sage-700/25 border-sage-300 dark:border-sage-600 text-sage-700 dark:text-sage-200'
                      : 'border-washi-300 dark:border-sumi-700 text-sumi-600 dark:text-sumi-300'
                }`}
              >
                {done && <Check className="w-3.5 h-3.5" />}
                <span>{m.label}</span>
                <span className="opacity-75">({mins}m)</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* MODULE 1: LISTENING */}
      {activeMod === 'listening' && (
        <ListeningWorkbench
          material={content.listening}
          lessonId={lesson.id}
          immersionMode={Boolean(profile?.immersionMode)}
          onComplete={() => markModuleDoneAndMove('listening', 'vocabulary')}
        />
      )}

      {/* MODULE 2: VOCABULARY & CHUNK ANALYSIS */}
      {activeMod === 'vocabulary' && (
        <div className="card-surface p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold">模組 2：本主題核心自然表達與句型</h2>
              <p className="text-xs text-sumi-500 mt-0.5">
                以高頻語言組合（Chunk）學習，將真正想在下次口說用出來的表達加入四維度複習。
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {content.listening.keyExpressions.map((exp) => (
              <div
                key={exp.expressionJa}
                className="rounded-xl border border-washi-300/80 dark:border-sumi-700 p-4 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold jp-text text-base">{exp.expressionJa}</span>
                    <span className="text-xs text-sumi-500 ml-2 jp-text">({exp.readingHiragana})</span>
                  </div>
                  <button
                    type="button"
                    disabled={savedVocabMap[exp.expressionJa]}
                    onClick={async () => {
                      const res = await fetch('/api/vocabulary', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          ...exp,
                          sourceType: 'daily_listening',
                          sourceLabel: content.themeTitleZh,
                        }),
                      });
                      if (res.ok) setSavedVocabMap((p) => ({ ...p, [exp.expressionJa]: true }));
                    }}
                    className="btn-secondary text-xs py-1.5"
                  >
                    {savedVocabMap[exp.expressionJa] ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <BookmarkPlus className="w-3.5 h-3.5" />
                    )}
                    <span>{savedVocabMap[exp.expressionJa] ? '已加入 SRS' : '加入四維度複習'}</span>
                  </button>
                </div>
                <p className="text-sm">{exp.meaningZh}</p>
                <div className="flex items-center gap-2 text-xs text-sumi-600 dark:text-sumi-300">
                  <button
                    type="button"
                    onClick={() => playJapaneseSpeech({ textJa: exp.exampleJa })}
                    className="p-1 rounded-md hover:bg-washi-200 dark:hover:bg-sumi-700"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-sage-600" />
                  </button>
                  <span className="jp-text">{exp.exampleJa}</span>
                </div>
                <p className="text-xs text-sumi-500">{exp.contextNoteZh}</p>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => markModuleDoneAndMove('vocabulary', 'shadowing')}
              className="btn-primary"
            >
              完成句型解析 → 進入跟讀與即時反應
            </button>
          </div>
        </div>
      )}

      {/* MODULE 3: SHADOWING & INSTANT RESPONSE */}
      {activeMod === 'shadowing' && (
        <div className="space-y-4">
          <SpeakingWorkbench
            scenario={content.speakingScenario}
            zone={lesson.zone}
            lessonId={lesson.id}
            shadowingSegments={content.listening.segments}
            instantPrompts={content.instantPrompts}
            freeSpeakingPrompt={content.freeSpeakingPrompt}
            defaultSubTab="shadowing"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => markModuleDoneAndMove('shadowing', 'speaking')}
              className="btn-primary"
            >
              完成跟讀與即時反應 → 進入 AI 情境口說
            </button>
          </div>
        </div>
      )}

      {/* MODULE 4: AI SPEAKING ROLEPLAY */}
      {activeMod === 'speaking' && (
        <div className="space-y-4">
          <SpeakingWorkbench
            scenario={content.speakingScenario}
            zone={lesson.zone}
            lessonId={lesson.id}
            shadowingSegments={content.listening.segments}
            instantPrompts={content.instantPrompts}
            freeSpeakingPrompt={content.freeSpeakingPrompt}
            defaultSubTab="roleplay"
            onRoleplayCompleted={() => markModuleDoneAndMove('speaking', 'review')}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => markModuleDoneAndMove('speaking', 'review')}
              className="btn-secondary"
            >
              前往最後一步：個人弱點複習 →
            </button>
          </div>
        </div>
      )}

      {/* MODULE 5: PERSONAL WEAKNESS REVIEW */}
      {activeMod === 'review' && (
        <div className="card-surface p-5 space-y-4">
          <h2 className="text-base font-semibold">模組 5：個人弱點快速回顧與收尾</h2>
          <p className="text-xs text-sumi-500">
            試著將今日剛學的新表達與先前的待複習項目做聲音連結，或直接進入完整複習中心完成當日 SRS。
          </p>

          {dueVocab.length > 0 ? (
            <div className="space-y-2">
              {dueVocab.map((v) => (
                <div
                  key={v.id}
                  className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold jp-text text-sm">{v.expressionJa}</span>
                    <span className="text-sumi-500 ml-2">{v.meaningZh}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sumi-400">
                      聽覺 {v.dimensions.listening.score}% · 主動口說 {v.dimensions.activeSpeaking.score}%
                    </span>
                    <button
                      type="button"
                      onClick={() => playJapaneseSpeech({ textJa: v.exampleJa || v.expressionJa })}
                      className="btn-ghost py-1 px-2"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-sumi-500">目前尚無待複習詞彙，剛才於聽力與口說儲存的表達已排入間隔複習。</p>
          )}

          <div className="flex flex-wrap justify-between gap-2 pt-2">
            <Link href="/review" className="btn-secondary">
              開啟完整多維度複習中心
            </Link>
            <button
              type="button"
              onClick={async () => {
                await markModuleDoneAndMove('review');
                router.push('/progress');
              }}
              className="btn-primary"
            >
              <Check className="w-4 h-4" />
              <span>完成今日整堂課程並查看進度</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
