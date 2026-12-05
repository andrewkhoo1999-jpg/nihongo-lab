'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardCheck,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { ZONE_METADATA, type ListeningMaterial, type VocabItem, type Zone } from '@/lib/types';
import { useApp } from '@/components/app-context';
import { playJapaneseSpeech } from '@/lib/speech/client-speech';

interface ZoneTrendStats {
  count: number;
  avgBlindAccuracy: number | null;
  avgBlindSelf: number | null;
  trend: Array<{
    id: string;
    dateKey: string;
    topicId: string;
    firstBlindAccuracy: number;
    firstBlindSelfRating: number;
    postTranscriptSelfRating: number | null;
  }>;
}

interface ProgressPayload {
  analytics: {
    currentZone: Zone;
    adaptation: {
      currentZone: Zone;
      recommendedZone: Zone;
      action: string;
      band: string;
      sampleCount: number;
      averageCompositeScore: number | null;
      rationaleZh: string;
    };
    studyTime: {
      last7DaysMinutes: number;
      totalSessions: number;
      dailySeries: Array<{ dateKey: string; minutes: number }>;
    };
    listeningByZone: Record<Zone, ZoneTrendStats>;
    speaking: {
      totalSessions: number;
      totalMinutes: number;
      completedRoleplays: number;
      taskSuccessCount: number;
      topRecurringErrors: Array<{ pattern: string; count: number }>;
    };
    vocabulary: {
      total: number;
      activeVocabCount: number;
      avgReading: number | null;
      avgListening: number | null;
      avgInstantUnderstanding: number | null;
      avgActiveSpeaking: number | null;
    };
    grammar: {
      total: number;
      active: number;
      improving: number;
      mastered: number;
    };
    immersion: {
      totalMediaItems: number;
      withComprehensionRecord: number;
      avgUnassistedPct: number | null;
    };
    weeklyCheckIn: {
      due: boolean;
      daysSinceLastWeekly: number | null;
      completedCount: number;
    };
  };
  monthlyReport: {
    generatedAt: string;
    periodDays: number;
    currentZone: Zone;
    observableProgress: string[];
    stillUnstable: string[];
    activeVocabularyPromoted: Array<{ expressionJa: string; meaningZh: string }>;
    nextMonthPriorities: string[];
    insufficientEvidence: string[];
  };
}

export default function ProgressPage() {
  const { patchProfile } = useApp();
  const [data, setData] = useState<ProgressPayload | null>(null);
  const [selectedZoneTab, setSelectedZoneTab] = useState<Zone>('zone2');

  // Weekly assessment state
  const [showWeekly, setShowWeekly] = useState(false);
  const [weeklyPkg, setWeeklyPkg] = useState<{
    zone: Zone;
    material: ListeningMaterial;
    crossContextVocab: VocabItem[];
  } | null>(null);
  const [wkSelf, setWkSelf] = useState(65);
  const [wkAns, setWkAns] = useState<Record<string, string>>({});
  const [wkRetell, setWkRetell] = useState('');
  const [wkResultMsg, setWkResultMsg] = useState<string | null>(null);

  const loadProgress = async () => {
    const res = await fetch('/api/progress', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setData(json);
      setSelectedZoneTab(json.analytics.currentZone);
    }
  };

  useEffect(() => {
    loadProgress();
  }, []);

  const openWeeklyCheckIn = async () => {
    setShowWeekly(true);
    setWkResultMsg(null);
    const res = await fetch('/api/assessment/weekly', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setWeeklyPkg({
        zone: json.zone,
        material: json.testPackage.material,
        crossContextVocab: json.testPackage.crossContextVocab || [],
      });
    }
  };

  const submitWeekly = async () => {
    if (!weeklyPkg) return;
    let correct = 0;
    for (const q of weeklyPkg.material.questions) {
      const ans = (wkAns[q.id] || '').trim();
      if (q.answerFormat === 'choice' && typeof q.correctIndex === 'number') {
        if (Number(ans) === q.correctIndex) correct += 1;
      } else if (ans.length >= 4) {
        correct += 1;
      }
    }
    const acc = Math.round((correct / Math.max(1, weeklyPkg.material.questions.length)) * 100);
    const res = await fetch('/api/assessment/weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        zone: weeklyPkg.zone,
        materialId: weeklyPkg.material.id,
        topicId: weeklyPkg.material.topicId,
        blindSelfRating: wkSelf,
        blindAccuracy: acc,
        retellingTranscript: wkRetell,
        durationSeconds: 900,
      }),
    });
    const json = await res.json();
    if (json.ok) {
      setWkResultMsg(json.summaryZh);
      await loadProgress();
    }
  };

  if (!data) {
    return <div className="card-surface p-6 text-sm text-sumi-500">載入真實學習紀錄中…</div>;
  }

  const { analytics, monthlyReport } = data;
  const zoneStats = analytics.listeningByZone[selectedZoneTab];
  const maxDailyMin = Math.max(30, ...analytics.studyTime.dailySeries.map((d) => d.minutes));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">學習進度、每週檢測與每月報告</h1>
          <p className="text-xs text-sumi-500 mt-1">
            所有數據皆來自您的真實學習紀錄；資料不足時明確顯示「尚無足夠資料」，且不同難度 Zone 嚴格分開統計。
          </p>
        </div>
        <button type="button" onClick={openWeeklyCheckIn} className="btn-primary text-xs">
          <ClipboardCheck className="w-4 h-4" />
          <span>{analytics.weeklyCheckIn.due ? '開始本週能力檢測（可替代今日課）' : '再做一次每週新素材檢測'}</span>
        </button>
      </div>

      {/* Weekly Check-in Panel */}
      {showWeekly && weeklyPkg && (
        <div className="card-surface p-5 space-y-4 border-sage-400">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">
              每週能力檢測（{weeklyPkg.zone.toUpperCase()} 新素材盲測 · 15–20 分鐘）
            </h2>
            <button type="button" onClick={() => setShowWeekly(false)} className="btn-ghost text-xs">
              關閉
            </button>
          </div>
          <p className="text-xs text-sumi-500">
            先不顯示逐字稿播放日文音訊，完成細節題與口頭重述，測試真實遷移能力。
          </p>
          <button
            type="button"
            onClick={() =>
              playJapaneseSpeech({
                textJa: weeklyPkg.material.segments.map((s) => s.textJa).join(' '),
                speed: ZONE_METADATA[weeklyPkg.zone].defaultSpeechRate,
              })
            }
            className="btn-primary text-xs"
          >
            <Volume2 className="w-4 h-4" /> 播放檢測音訊（無字幕）
          </button>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span>無字幕理解度自評</span>
              <span className="font-semibold text-sage-600">{wkSelf}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={wkSelf}
              onChange={(e) => setWkSelf(Number(e.target.value))}
              className="w-full accent-sage-600"
            />
          </div>

          {weeklyPkg.material.questions.map((q, idx) => (
            <div key={q.id} className="space-y-1.5 text-sm">
              <p className="font-medium jp-text">
                Q{idx + 1}. {q.questionJa}
              </p>
              {q.answerFormat === 'choice' && q.options ? (
                <div className="grid gap-1.5">
                  {q.options.map((o, oi) => (
                    <button
                      key={oi}
                      type="button"
                      onClick={() => setWkAns((p) => ({ ...p, [q.id]: String(oi) }))}
                      className={`text-left px-3 py-2 rounded-xl border text-xs jp-text ${
                        wkAns[q.id] === String(oi)
                          ? 'border-sage-600 bg-sage-50 dark:bg-sage-700/30'
                          : 'border-washi-300 dark:border-sumi-700'
                      }`}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              ) : (
                <input
                  value={wkAns[q.id] || ''}
                  onChange={(e) => setWkAns((p) => ({ ...p, [q.id]: e.target.value }))}
                  placeholder="簡短回答關鍵細節"
                  className="input-field"
                />
              )}
            </div>
          ))}

          <div>
            <label className="text-xs text-sumi-500 block mb-1">日文口頭重述紀錄</label>
            <textarea
              rows={2}
              value={wkRetell}
              onChange={(e) => setWkRetell(e.target.value)}
              placeholder="用自己的日文簡述剛聽到的重點"
              className="input-field jp-text"
            />
          </div>

          {wkResultMsg ? (
            <div className="rounded-xl bg-sage-50 dark:bg-sage-700/20 p-3 text-xs text-sage-700 dark:text-sage-200">
              {wkResultMsg}
            </div>
          ) : (
            <button type="button" onClick={submitWeekly} className="btn-primary">
              <Check className="w-4 h-4" /> 提交每週能力檢測
            </button>
          )}
        </div>
      )}

      {/* Adaptive Difficulty Status */}
      <div className="card-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <TrendingUp className="w-4 h-4 text-sage-600" />
            <span>自適應難度引擎診斷（目前：{analytics.currentZone.toUpperCase()}）</span>
          </div>
          <span className="text-xs text-sumi-500">
            獨立樣本：{analytics.adaptation.sampleCount} 次
          </span>
        </div>
        <p className="text-sm text-sumi-700 dark:text-washi-100">
          {analytics.adaptation.rationaleZh}
        </p>
        {(analytics.adaptation.action === 'step_up' || analytics.adaptation.action === 'step_down') && (
          <button
            type="button"
            onClick={async () => {
              await patchProfile({ currentZone: analytics.adaptation.recommendedZone });
              await loadProgress();
            }}
            className="btn-primary text-xs"
          >
            套用建議難度：{analytics.adaptation.recommendedZone.toUpperCase()}
          </button>
        )}
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card-surface p-4">
          <div className="text-xs text-sumi-500">近 7 天學習時間</div>
          <div className="text-2xl font-semibold mt-1">{analytics.studyTime.last7DaysMinutes} 分</div>
        </div>
        <div className="card-surface p-4">
          <div className="text-xs text-sumi-500">口說實際練習</div>
          <div className="text-2xl font-semibold mt-1">{analytics.speaking.totalMinutes} 分</div>
          <div className="text-[11px] text-sumi-400">
            任務達成 {analytics.speaking.taskSuccessCount}/{analytics.speaking.completedRoleplays}
          </div>
        </div>
        <div className="card-surface p-4">
          <div className="text-xs text-sumi-500">主動詞彙成長</div>
          <div className="text-2xl font-semibold mt-1">
            {analytics.vocabulary.activeVocabCount} / {analytics.vocabulary.total}
          </div>
          <div className="text-[11px] text-sumi-400">跨日跨情境口說驗證</div>
        </div>
        <div className="card-surface p-4">
          <div className="text-xs text-sumi-500">真實媒體沉浸庫</div>
          <div className="text-2xl font-semibold mt-1">{analytics.immersion.totalMediaItems} 部</div>
          <div className="text-[11px] text-sumi-400">
            平均無字幕 {analytics.immersion.avgUnassistedPct !== null ? `${analytics.immersion.avgUnassistedPct}%` : '尚無資料'}
          </div>
        </div>
      </div>

      {/* Daily Study Minutes Chart */}
      <div className="card-surface p-5 space-y-3">
        <h2 className="text-sm font-semibold">每日實際學習分鐘數</h2>
        {analytics.studyTime.dailySeries.length === 0 ? (
          <p className="text-xs text-sumi-500 py-4 text-center">尚無足夠資料（完成聽力、口說或複習後將自動記錄）。</p>
        ) : (
          <div className="flex items-end gap-2 h-36 pt-4 overflow-x-auto">
            {analytics.studyTime.dailySeries.map((d) => {
              const hPct = Math.max(8, Math.round((d.minutes / maxDailyMin) * 100));
              return (
                <div key={d.dateKey} className="flex flex-col items-center gap-1 min-w-[36px] flex-1">
                  <span className="text-[10px] text-sumi-500">{d.minutes}m</span>
                  <div className="w-full max-w-[28px] h-24 flex items-end">
                    <div
                      className="w-full rounded-t-lg bg-sage-600/85"
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-sumi-400">{d.dateKey.slice(5)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Listening Performance Strictly Separated by Zone */}
      <div className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">各難度 Zone 首次無字幕聽力趨勢（絕不跨區混比）</h2>
            <p className="text-xs text-sumi-500 mt-0.5">
              切換不同 Zone 查看該區獨立的首次盲聽答題率與自評理解率。
            </p>
          </div>
          <div className="flex gap-1.5">
            {(['zone1', 'zone2', 'zone3', 'zone4'] as Zone[]).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setSelectedZoneTab(z)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                  selectedZoneTab === z
                    ? 'bg-sage-600 text-white'
                    : 'bg-washi-200 dark:bg-sumi-700 text-sumi-600 dark:text-sumi-200'
                }`}
              >
                {z.toUpperCase()} ({analytics.listeningByZone[z].count})
              </button>
            ))}
          </div>
        </div>

        {zoneStats.count === 0 ? (
          <p className="text-xs text-sumi-500 py-4 text-center">
            {selectedZoneTab.toUpperCase()} 尚無足夠資料。
          </p>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3">
                <span className="text-sumi-500">平均首次無字幕答題率：</span>
                <span className="font-semibold text-base ml-1">{zoneStats.avgBlindAccuracy}%</span>
              </div>
              <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3">
                <span className="text-sumi-500">平均首次無字幕自評理解：</span>
                <span className="font-semibold text-base ml-1">{zoneStats.avgBlindSelf}%</span>
              </div>
            </div>

            <div className="space-y-2">
              {zoneStats.trend.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-washi-300/70 dark:border-sumi-700 px-3.5 py-2.5 text-xs space-y-1.5"
                >
                  <div className="flex justify-between">
                    <span className="font-medium">
                      {t.dateKey} · {t.topicId}
                    </span>
                    <span className="text-sumi-500">
                      盲聽答題 {t.firstBlindAccuracy}% ／ 盲聽自評 {t.firstBlindSelfRating}%
                      {t.postTranscriptSelfRating !== null && ` → 解析後 ${t.postTranscriptSelfRating}%`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="h-1.5 rounded-full bg-washi-200 dark:bg-sumi-700 overflow-hidden">
                      <div
                        className="h-full bg-sage-600"
                        style={{ width: `${t.firstBlindAccuracy}%` }}
                      />
                    </div>
                    <div className="h-1.5 rounded-full bg-washi-200 dark:bg-sumi-700 overflow-hidden">
                      <div
                        className="h-full bg-indigojp-500"
                        style={{ width: `${t.firstBlindSelfRating}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 4-Week Monthly Capability Report */}
      <div className="card-surface p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">近 30 天（每月）能力綜合報告</h2>
          <span className="text-xs text-sumi-400">依據真實資料庫即時彙整</span>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl bg-sage-50/70 dark:bg-sage-700/15 p-4 space-y-1.5">
            <div className="font-semibold text-sage-700 dark:text-sage-200">可觀察的進步</div>
            {monthlyReport.observableProgress.length === 0 ? (
              <p className="text-sumi-500">尚無足夠紀錄支持顯著進步結論。</p>
            ) : (
              monthlyReport.observableProgress.map((p, i) => <p key={i}>• {p}</p>)
            )}
          </div>

          <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-4 space-y-1.5">
            <div className="font-semibold">仍不穩定的面向</div>
            {monthlyReport.stillUnstable.length === 0 ? (
              <p className="text-sumi-500">尚無足夠紀錄。</p>
            ) : (
              monthlyReport.stillUnstable.map((s, i) => <p key={i}>• {s}</p>)
            )}
          </div>

          <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-4 space-y-1.5">
            <div className="font-semibold">下個月建議優先訓練方向</div>
            {monthlyReport.nextMonthPriorities.map((n, i) => (
              <p key={i}>• {n}</p>
            ))}
          </div>

          <div className="rounded-xl border border-clay-400/50 bg-clay-400/5 p-4 space-y-1.5">
            <div className="font-semibold text-clay-500 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5" /> 缺乏足夠證據的項目（不作過度推論）
            </div>
            {monthlyReport.insufficientEvidence.length === 0 ? (
              <p className="text-sumi-500">主要能力面向均已有充足紀錄。</p>
            ) : (
              monthlyReport.insufficientEvidence.map((ins, i) => <p key={i}>• {ins}</p>)
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
