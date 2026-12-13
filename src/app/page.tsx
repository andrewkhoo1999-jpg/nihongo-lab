'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BookOpen,
  Clock,
  Compass,
  Headphones,
  Info,
  Mic,
  Play,
  Sparkles,
} from 'lucide-react';
import { useApp } from '@/components/app-context';
import { ZONE_METADATA, type DailyDuration, type GrammarWeakness } from '@/lib/types';
import type { DailyLessonRecord } from '@/lib/db/repositories';
import { CURRICULUM_TOPICS } from '@/lib/curriculum/topics';

export default function HomePage() {
  const router = useRouter();
  const { profile, capabilities, patchProfile } = useApp();

  const [duration, setDuration] = useState<DailyDuration>(30);
  const [selectedTopicId, setSelectedTopicId] = useState<string>('');
  const [unfinished, setUnfinished] = useState<DailyLessonRecord | null>(null);
  const [todaySummary, setTodaySummary] = useState<{
    completedLessonsToday: number;
    totalLessonsToday: number;
    plannedMinutesToday: number;
    loggedMinutesToday: number;
    lessonsToday: Array<{
      id: string;
      themeTitleZh: string;
      themeTitleJa: string;
      durationMinutes: number;
      zone: string;
      status: string;
      completedModulesCount: number;
    }>;
  } | null>(null);
  const [dueVocabCount, setDueVocabCount] = useState<number>(0);
  const [weaknesses, setWeaknesses] = useState<GrammarWeakness[]>([]);
  const [studiedTopicIds, setStudiedTopicIds] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const isJa = Boolean(profile?.immersionMode);
  const currentZone = profile?.currentZone || 'zone2';

  useEffect(() => {
    if (profile?.dailyMinutes) setDuration(profile.dailyMinutes);
  }, [profile?.dailyMinutes]);

  useEffect(() => {
    Promise.all([
      fetch('/api/lessons', { cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/vocabulary', { cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/grammar', { cache: 'no-store' }).then((r) => r.json()),
    ])
      .then(([lessonsJson, vocabJson, grammarJson]) => {
        setUnfinished(lessonsJson.unfinished || null);
        setTodaySummary(lessonsJson.todaySummary || null);
        setStudiedTopicIds(Array.isArray(lessonsJson.studiedTopicIds) ? lessonsJson.studiedTopicIds : []);
        setDueVocabCount(vocabJson.dueCount || 0);
        setWeaknesses(
          (grammarJson.items || []).filter((g: GrammarWeakness) => g.status !== 'mastered')
        );
      })
      .catch(() => undefined);
  }, []);

  const handleSelectDuration = async (mins: DailyDuration) => {
    setDuration(mins);
    await patchProfile({ dailyMinutes: mins });
  };

  const handleStartTodayLesson = async (forceNew = false) => {
    setGenerating(true);
    setStatusNote(null);
    try {
      const res = await fetch('/api/lessons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          durationMinutes: duration,
          zone: currentZone,
          topicId: selectedTopicId || undefined,
          forceNew,
        }),
      });
      const json = await res.json();
      if (!json.ok || !json.lesson) {
        setStatusNote(json.error || '無法建立今日課程');
        return;
      }
      router.push(`/lesson/${json.lesson.id}`);
    } catch {
      setStatusNote('建立課程時發生網路錯誤');
    } finally {
      setGenerating(false);
    }
  };

  const allocationPreview: Record<DailyDuration, number[]> = {
    20: [6, 3, 3, 6, 2],
    30: [8, 5, 5, 8, 4],
    40: [12, 5, 7, 12, 4],
  };

  const previewMins = allocationPreview[duration];

  return (
    <div className="space-y-6">
      {/* Greeting Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-widest text-sage-600 dark:text-sage-300 font-medium">
            {isJa ? '今日のイマージョン学習' : '今日沉浸式學習計畫'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight mt-1">
            {isJa ? '日本語 Lab へようこそ' : '自然日語，從聽懂到說出口'}
          </h1>
        </div>
        <div className="text-right text-xs text-sumi-500 dark:text-sumi-400">
          <div>
            {ZONE_METADATA[currentZone].code} · {ZONE_METADATA[currentZone].nameEn}
          </div>
          <div>
            補強 {profile?.reinforcementZone.toUpperCase() || 'ZONE1'} ／ 挑戰{' '}
            {profile?.challengeZone.toUpperCase() || 'ZONE3'}
          </div>
        </div>
      </div>

      {/* Initial Diagnostic Callout (if not completed) */}
      {profile && (profile.diagnosticStatus === 'not_started' || profile.diagnosticStatus === 'in_progress') && (
        <div className="card-surface p-5 border-sage-400/60 bg-sage-50/70 dark:bg-sage-700/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-sage-700 dark:text-sage-200">
              <Compass className="w-4 h-4" />
              <span>
                {profile.diagnosticStatus === 'in_progress'
                  ? `繼續未完成的初始能力診斷（第 ${profile.diagnosticProgressStep + 1} / 9 題）`
                  : '建立你的真實聽說基準：20–30 分鐘初始能力診斷（可分段／可略過）'}
              </span>
            </div>
            <p className="text-xs text-sumi-600 dark:text-sumi-300 leading-relaxed">
              系統已參考你的 JLPT N2（100/180）背景，但不以檢定分數取代即時聽力與口說評估。預設從 Zone 2 Normal Native 起測。
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link href="/diagnostic" className="btn-primary text-xs">
              {profile.diagnosticStatus === 'in_progress' ? '繼續診斷' : '開始診斷'}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* Resume Unfinished Lesson Card */}
      {unfinished && (
        <div className="card-surface p-5 border-indigojp-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-indigojp-500">
              上次未完成的課程（{unfinished.status === 'paused' ? '已暫停' : '進行中'} ·{' '}
              {unfinished.durationMinutes} 分鐘）
            </div>
            <h2 className="text-base font-semibold jp-text">
              {unfinished.content.themeTitleJa}{' '}
              {!isJa && <span className="font-normal text-sumi-500">· {unfinished.content.themeTitleZh}</span>}
            </h2>
            <p className="text-xs text-sumi-500">
              已完成 {unfinished.completedModules.length} / 5 模組 · 目前停在「{unfinished.currentModule}」
            </p>
          </div>
          <Link href={`/lesson/${unfinished.id}`} className="btn-primary shrink-0">
            <Play className="w-4 h-4" />
            <span>繼續上次課程</span>
          </Link>
        </div>
      )}

      {/* Main Daily Lesson Card */}
      <div className="card-surface p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">
              {isJa ? '今日のテーマ別レッスン' : '開始今日主題式課程'}
            </h2>
            <p className="text-xs text-sumi-500 dark:text-sumi-400 mt-0.5">
              單一真實情境貫穿「自然聽力 → 句型解析 → 跟讀即時反應 → AI 口說 → 弱點複習」
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-sumi-500">
            <Clock className="w-3.5 h-3.5" />
            預估 {duration} 分鐘（非強制倒數）
          </span>
        </div>

        {/* 20 / 30 / 40 min selector */}
        <div className="grid grid-cols-3 gap-2.5">
          {([20, 30, 40] as DailyDuration[]).map((mins) => {
            const labels: Record<DailyDuration, string> = {
              20: '輕量模式',
              30: '標準模式（預設）',
              40: '完整模式',
            };
            const active = duration === mins;
            return (
              <button
                key={mins}
                type="button"
                onClick={() => handleSelectDuration(mins)}
                className={`rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-sage-600 bg-sage-50 dark:bg-sage-700/25'
                    : 'border-washi-300 dark:border-sumi-700 hover:bg-washi-200/50 dark:hover:bg-sumi-700/40'
                }`}
              >
                <div className="text-base font-semibold">{mins} 分鐘</div>
                <div className="text-xs text-sumi-500 dark:text-sumi-400 mt-0.5">{labels[mins]}</div>
              </button>
            );
          })}
        </div>

        {/* Module time allocation bar */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          {[
            { name: '自然聽力', min: previewMins[0] },
            { name: '詞彙句型', min: previewMins[1] },
            { name: '跟讀反應', min: previewMins[2] },
            { name: 'AI 口說', min: previewMins[3] },
            { name: '弱點複習', min: previewMins[4] },
          ].map((m) => (
            <div
              key={m.name}
              className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 px-3 py-2 flex items-center justify-between"
            >
              <span className="text-sumi-600 dark:text-sumi-300">{m.name}</span>
              <span className="font-semibold text-sage-700 dark:text-sage-300">{m.min}m</span>
            </div>
          ))}
        </div>

        {/* Optional Topic Picker */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs text-sumi-500">
            <span>自動推薦會永久避開所有已上過的主題</span>
            <span className="font-medium text-sage-700 dark:text-sage-300">
              尚未上過：{Math.max(0, CURRICULUM_TOPICS.length - studiedTopicIds.length)} / {CURRICULUM_TOPICS.length} 主題
            </span>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            <select
              aria-label="選擇今日主題"
              value={selectedTopicId}
              onChange={(e) => setSelectedTopicId(e.target.value)}
              className="input-field sm:flex-1"
            >
              <option value="">自動推薦全新主題（絕不重複已上過課程）</option>
              <optgroup label="旅遊情境（12 主題）">
                {CURRICULUM_TOPICS.filter((t) => t.category === 'travel').map((t) => {
                  const done = studiedTopicIds.includes(t.id);
                  return (
                    <option key={t.id} value={t.id}>
                      {done ? '✓ 已上過｜' : '🆕 '}
                      {t.titleZh} — {t.titleJa}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="日常生活（14 主題）">
                {CURRICULUM_TOPICS.filter((t) => t.category === 'daily').map((t) => {
                  const done = studiedTopicIds.includes(t.id);
                  return (
                    <option key={t.id} value={t.id}>
                      {done ? '✓ 已上過｜' : '🆕 '}
                      {t.titleZh} — {t.titleJa}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="進階深度（9 主題）">
                {CURRICULUM_TOPICS.filter((t) => t.category === 'advanced').map((t) => {
                  const done = studiedTopicIds.includes(t.id);
                  return (
                    <option key={t.id} value={t.id}>
                      {done ? '✓ 已上過｜' : '🆕 '}
                      {t.titleZh} — {t.titleJa}
                    </option>
                  );
                })}
              </optgroup>
            </select>

            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                disabled={generating}
                onClick={() => handleStartTodayLesson(true)}
                className="btn-primary px-5 py-3"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {generating
                    ? '正在生成全新課程…'
                    : todaySummary && todaySummary.totalLessonsToday > 0
                      ? `開啟全新 ${duration} 分鐘加練課程`
                      : '開啟全新主題課程'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {todaySummary && (todaySummary.totalLessonsToday > 0 || todaySummary.loggedMinutesToday > 0) && (
          <div className="rounded-xl bg-sage-50/70 dark:bg-sage-700/15 border border-sage-300/60 p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-sage-700 dark:text-sage-200">
                今日已累計：{todaySummary.totalLessonsToday} 組課程（完成 {todaySummary.completedLessonsToday} 組）· 規劃 {todaySummary.plannedMinutesToday} 分鐘 · 實計 {todaySummary.loggedMinutesToday} 分鐘
              </span>
              <span className="text-sumi-500">同一天可不限次數加練，紀錄自動疊加</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {todaySummary.lessonsToday.map((l, i) => (
                <Link
                  key={l.id}
                  href={`/lesson/${l.id}`}
                  className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-sumi-800 border border-washi-300 dark:border-sumi-700 hover:border-sage-500 transition"
                >
                  第 {i + 1} 組：{l.themeTitleZh}（{l.durationMinutes}m · {l.status === 'completed' ? '已完成' : `${l.completedModulesCount}/5`}）
                </Link>
              ))}
            </div>
          </div>
        )}

        {statusNote && (
          <div className="rounded-xl border border-clay-500/40 bg-clay-500/10 p-3 text-xs text-clay-600 dark:text-clay-300 leading-relaxed">
            {statusNote}
          </div>
        )}
      </div>

      {/* Secondary Overview Grid */}
      <div className="grid sm:grid-cols-3 gap-4">
        <Link href="/review" className="card-surface p-5 hover:border-sage-400 transition space-y-2">
          <div className="flex items-center justify-between text-xs text-sumi-500">
            <span>到期複習項目</span>
            <BookOpen className="w-4 h-4 text-sage-600" />
          </div>
          <div className="text-2xl font-semibold">{dueVocabCount}</div>
          <p className="text-xs text-sumi-500">四維度間隔複習（讀・聽・即時理解・主動口說）</p>
        </Link>

        <Link href="/listening" className="card-surface p-5 hover:border-sage-400 transition space-y-2">
          <div className="flex items-center justify-between text-xs text-sumi-500">
            <span>目前主要聽力區域</span>
            <Headphones className="w-4 h-4 text-sage-600" />
          </div>
          <div className="text-xl font-semibold">{ZONE_METADATA[currentZone].code}</div>
          <p className="text-xs text-sumi-500">{ZONE_METADATA[currentZone].nameZh}</p>
        </Link>

        <Link href="/speaking" className="card-surface p-5 hover:border-sage-400 transition space-y-2">
          <div className="flex items-center justify-between text-xs text-sumi-500">
            <span>待加強文法與口語重點</span>
            <Mic className="w-4 h-4 text-sage-600" />
          </div>
          <div className="text-2xl font-semibold">{weaknesses.length}</div>
          <p className="text-xs text-sumi-500 truncate">
            {weaknesses[0] ? `優先：${weaknesses[0].patternJa}` : '暫無活躍弱點紀錄'}
          </p>
        </Link>
      </div>

      {/* Honest API / Storage Status Footnote */}
      {capabilities && capabilities.limitationsZh.length > 0 && (
        <div className="rounded-2xl border border-washi-300 dark:border-sumi-700 bg-washi-50/60 dark:bg-sumi-800/50 p-4 text-xs text-sumi-600 dark:text-sumi-300 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-sumi-700 dark:text-washi-100">
            <Info className="w-4 h-4 text-sage-600" />
            <span>目前服務模式與功能說明（透明標示）</span>
          </div>
          {capabilities.limitationsZh.map((lim, i) => (
            <p key={i}>• {lim}</p>
          ))}
          <p className="pt-1 text-sumi-400">
            資料儲存：本機 SQLite（支援於{' '}
            <Link href="/settings" className="underline">
              個人設定
            </Link>{' '}
            進行 JSON 完整備份與還原）。
          </p>
        </div>
      )}
    </div>
  );
}
