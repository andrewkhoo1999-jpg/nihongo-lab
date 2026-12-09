'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  Database,
  Download,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '@/components/app-context';
import {
  ZONE_METADATA,
  type CorrectionMode,
  type DailyDuration,
  type SpeakingMode,
  type Zone,
} from '@/lib/types';
import { clearAllRecordings, listRecordings } from '@/lib/storage/recordings-idb';

interface UsageSummary {
  budget: {
    dailySpentUsd: number;
    monthlySpentUsd: number;
    dailyBudgetUsd: number;
    monthlyBudgetUsd: number;
    warningMessageZh: string | null;
    hasUnknownCostEntries: boolean;
  };
  cacheHitRate: number;
  recentLogs: Array<{
    id: string;
    dateKey: string;
    service: string;
    provider: string;
    model: string;
    inputUnits: number;
    outputUnits: number;
    cacheHit: boolean;
    estimatedCostUsd: number | null;
    costStatus: string;
  }>;
}

export default function SettingsPage() {
  const { profile, capabilities, cloudSync, patchProfile, refreshAppState } = useApp();
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [recordingCount, setRecordingCount] = useState(0);
  const [dailyCap, setDailyCap] = useState('1.0');
  const [monthlyCap, setMonthlyCap] = useState('15.0');
  const [dailyNewLimit, setDailyNewLimit] = useState(4);
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadMeta = async () => {
    const [uRes, recs] = await Promise.all([
      fetch('/api/usage', { cache: 'no-store' }).then((r) => r.json()),
      listRecordings(),
    ]);
    if (uRes.ok) setUsage(uRes);
    setRecordingCount(recs.length);
  };

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    if (!profile) return;
    setDailyCap(String(profile.dailyBudgetUsd));
    setMonthlyCap(String(profile.monthlyBudgetUsd));
    setDailyNewLimit(profile.dailyNewExpressionsLimit);
  }, [profile]);

  const handleSaveBudgets = async () => {
    const d = Math.max(0, Number(dailyCap) || 0);
    const m = Math.max(0, Number(monthlyCap) || 0);
    await patchProfile({
      dailyBudgetUsd: d,
      monthlyBudgetUsd: m,
      dailyNewExpressionsLimit: dailyNewLimit,
    });
    await refreshAppState();
    await loadMeta();
    setStatusMsg('已更新費用上限與每日學習設定。');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await fetch('/api/backup/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const json = await res.json();
      if (!json.ok) {
        setStatusMsg(`還原失敗：${json.error}`);
        return;
      }
      await refreshAppState();
      await loadMeta();
      setStatusMsg('備份檔已成功匯入並還原所有學習紀錄！');
    } catch {
      setStatusMsg('無法解析 JSON 備份檔案，請確認格式正確。');
    }
  };

  const handleClearRecordings = async () => {
    await clearAllRecordings();
    setRecordingCount(0);
    setStatusMsg('已刪除瀏覽器中所有本機錄音檔。');
  };

  const handleClearHistory = async () => {
    const ok = window.confirm('確定要刪除所有學習紀錄（聽力、口說、詞彙、文法弱點與真實媒體庫）？此動作無法復原，建議先匯出 JSON 備份。');
    if (!ok) return;
    await fetch('/api/profile?keepProfile=true', { method: 'DELETE' });
    await refreshAppState();
    await loadMeta();
    setStatusMsg('已清除所有學習紀錄。');
  };

  if (!profile) {
    return <div className="card-surface p-6 text-sm text-sumi-500">載入個人設定中…</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">個人設定、成本控管與資料隱私</h1>
        <p className="text-xs text-sumi-500 mt-1">
          所有 API Key 僅存在於伺服器 <code>.env.local</code>，絕不會暴露至瀏覽器前端。
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-xl bg-sage-50 dark:bg-sage-700/20 border border-sage-400/50 px-4 py-3 text-xs text-sage-700 dark:text-sage-200 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Learning Preferences */}
      <div className="card-surface p-5 space-y-4">
        <h2 className="text-base font-semibold">學習機制偏好</h2>

        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <div>
            <label className="text-xs text-sumi-500 block mb-1">預設每日學習時間</label>
            <select
              value={profile.dailyMinutes}
              onChange={(e) => patchProfile({ dailyMinutes: Number(e.target.value) as DailyDuration })}
              className="input-field"
            >
              <option value={20}>20 分鐘（輕量）</option>
              <option value={30}>30 分鐘（標準・預設）</option>
              <option value={40}>40 分鐘（完整）</option>
            </select>
          </div>

          <div>
            <label className="text-xs text-sumi-500 block mb-1">目前主要自然日語 Zone</label>
            <select
              value={profile.currentZone}
              onChange={(e) => patchProfile({ currentZone: e.target.value as Zone })}
              className="input-field"
            >
              {(['zone1', 'zone2', 'zone3', 'zone4'] as Zone[]).map((z) => (
                <option key={z} value={z}>
                  {ZONE_METADATA[z].code} — {ZONE_METADATA[z].nameEn} ({ZONE_METADATA[z].nameZh})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs text-sumi-500 block mb-1">AI 口說預設模式</label>
            <select
              value={profile.speakingDefaultMode}
              onChange={(e) => patchProfile({ speakingDefaultMode: e.target.value as SpeakingMode })}
              className="input-field"
            >
              <option value="guided">Guided Conversation（關鍵字提示）</option>
              <option value="natural">Natural Conversation（預設自然對話）</option>
              <option value="challenge">Challenge Conversation（快語速・變化）</option>
            </select>
          </div>

          <div>
            <label className="text-xs text-sumi-500 block mb-1">口說糾正方式</label>
            <select
              value={profile.correctionMode}
              onChange={(e) => patchProfile({ correctionMode: e.target.value as CorrectionMode })}
              className="input-field"
            >
              <option value="end_of_session">對話結束後集中回饋（預設不打斷）</option>
              <option value="immediate">每回合即時顯示修正提示</option>
            </select>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-4 pt-2 border-t border-washi-300/70 dark:border-sumi-700 text-sm">
          <div>
            <label className="text-xs text-sumi-500 block mb-1">每日新增自然表達上限（預設 3–5）</label>
            <input
              type="number"
              min={1}
              max={15}
              value={dailyNewLimit}
              onChange={(e) => setDailyNewLimit(Number(e.target.value))}
              className="input-field"
            />
          </div>
          <div>
            <label className="text-xs text-sumi-500 block mb-1">每日估算費用上限 (USD)</label>
            <input
              type="number"
              step="0.1"
              min={0}
              value={dailyCap}
              onChange={(e) => setDailyCap(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="text-xs text-sumi-500 block mb-1">每月估算費用上限 (USD)</label>
            <input
              type="number"
              step="1"
              min={0}
              value={monthlyCap}
              onChange={(e) => setMonthlyCap(e.target.value)}
              className="input-field"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={profile.keepRecordings}
              onChange={(e) => patchProfile({ keepRecordings: e.target.checked })}
              className="accent-sage-600"
            />
            <span>於本機瀏覽器保留跟讀與口說錄音以供比對（目前儲存 {recordingCount} 筆）</span>
          </label>
          <button type="button" onClick={handleSaveBudgets} className="btn-primary text-xs">
            儲存設定與費用上限
          </button>
        </div>
      </div>

      {/* AI Provider & Cost Usage */}
      <div className="card-surface p-5 space-y-4">
        <h2 className="text-base font-semibold">AI 與語音服務狀態・用量估算</h2>

        {capabilities && (
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3">
              <div className="text-sumi-400">LLM 引擎</div>
              <div className="font-semibold mt-0.5">
                {capabilities.llmConfigured
                  ? `${capabilities.llmProvider} (${capabilities.llmModel})`
                  : '未設定（使用內建精選教材）'}
              </div>
              {capabilities.backupLlmConfigured && (
                <div className="text-[11px] text-sage-700 dark:text-sage-300 mt-1">
                  備援已啟用：{capabilities.backupLlmModel}
                </div>
              )}
              {capabilities.backupLlmKeyFormatWarningZh && (
                <div className="text-[11px] text-clay-500 mt-1">
                  ⚠ {capabilities.backupLlmKeyFormatWarningZh}
                </div>
              )}
            </div>
            <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3">
              <div className="text-sumi-400">語音辨識 (STT)</div>
              <div className="font-semibold mt-0.5">
                {capabilities.sttConfigured
                  ? capabilities.sttProvider
                  : '瀏覽器 Web Speech (ja-JP)'}
              </div>
            </div>
            <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3">
              <div className="text-sumi-400">語音合成 (TTS)</div>
              <div className="font-semibold mt-0.5">
                {capabilities.ttsConfigured
                  ? `${capabilities.ttsProvider}（快取命中率 ${usage?.cacheHitRate ?? 0}%）`
                  : '瀏覽器日文合成語音 (ja-JP)'}
              </div>
            </div>
          </div>
        )}

        {usage && (
          <div className="rounded-xl border border-washi-300/80 dark:border-sumi-700 p-4 text-xs space-y-2">
            <div className="flex flex-wrap justify-between gap-2">
              <span>
                今日估算費用：<strong>${usage.budget.dailySpentUsd.toFixed(4)}</strong> / $
                {usage.budget.dailyBudgetUsd.toFixed(2)} USD（估算值）
              </span>
              <span>
                本月估算費用：<strong>${usage.budget.monthlySpentUsd.toFixed(4)}</strong> / $
                {usage.budget.monthlyBudgetUsd.toFixed(2)} USD（估算值）
              </span>
            </div>
            <p className="text-sumi-400">
              註：費用係依公開參考費率估算（無即時帳單 API 之模型將標記為 unknown）；達 80% 提示警告、達 100% 自動停止新付費請求。
            </p>
          </div>
        )}
      </div>

      {/* Privacy & Data Transmission Disclosure */}
      <div className="card-surface p-5 space-y-3">
        <div className="flex items-center gap-2 font-semibold text-base">
          <ShieldCheck className="w-4 h-4 text-sage-600" />
          <span>雲端同步狀態與隱私說明</span>
        </div>

        <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3.5 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              {cloudSync?.configured
                ? `Firebase Firestore 已連線（專案：${cloudSync.projectId}）`
                : '目前為本機 SQLite 模式（尚未設定 Firebase Firestore）'}
            </span>
            {cloudSync?.lastSyncedAt && (
              <span className="text-sumi-400">
                最近同步：{new Date(cloudSync.lastSyncedAt).toLocaleString()}
              </span>
            )}
          </div>
          {cloudSync?.lastError && <p className="text-clay-500">{cloudSync.lastError}</p>}
          {cloudSync?.configured && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  try {
                    const res = await fetch('/api/sync', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ direction: 'push' }),
                    });
                    const json = await res.json();
                    setStatusMsg(json.messageZh || json.error || '同步完成');
                    await refreshAppState();
                  } finally {
                    setSyncing(false);
                  }
                }}
                className="btn-secondary text-xs py-1.5"
              >
                立即上傳同步至 Firebase
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  try {
                    const res = await fetch('/api/sync', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ direction: 'pull' }),
                    });
                    const json = await res.json();
                    setStatusMsg(json.messageZh || json.error || '已拉取最新雲端資料');
                    await refreshAppState();
                    await loadMeta();
                  } finally {
                    setSyncing(false);
                  }
                }}
                className="btn-secondary text-xs py-1.5"
              >
                從 Firebase 拉取最新進度
              </button>
            </div>
          )}
        </div>

        <div className="space-y-1.5 text-xs text-sumi-600 dark:text-sumi-300 leading-relaxed">
          {capabilities?.dataTransmissionNoticeZh.map((line, i) => (
            <p key={i}>• {line}</p>
          ))}
          <p className="text-sumi-400 pt-1">
            {capabilities?.crossDeviceSyncEnabled
              ? `跨裝置同步已啟用（Firebase Firestore）${capabilities.pinProtectionEnabled ? '，且已啟用個人存取密碼保護。' : '。建議於伺服器環境變數設定 APP_ACCESS_PIN 保護您的個人資料。'}`
              : '尚未設定 Firebase Firestore；如需手機與電腦同步並永久保存於免費雲端，請設定環境變數 FIREBASE_SERVICE_ACCOUNT_JSON。'}
          </p>
        </div>
      </div>

      {/* Backup, Export, Restore & Deletion */}
      <div className="card-surface p-5 space-y-4">
        <div className="flex items-center gap-2 font-semibold text-base">
          <Database className="w-4 h-4 text-sage-600" />
          <span>資料備份、匯出與刪除</span>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <a href="/api/backup/export" className="btn-primary text-xs">
            <Download className="w-4 h-4" /> 匯出完整 JSON 備份
          </a>

          <label className="btn-secondary text-xs cursor-pointer">
            <Upload className="w-4 h-4" /> 匯入 JSON 還原備份
            <input type="file" accept=".json" className="hidden" onChange={handleImportBackup} />
          </label>

          <a href="/api/backup/csv?kind=vocabulary" className="btn-secondary text-xs">
            <Download className="w-4 h-4" /> 匯出詞彙掌握 CSV
          </a>

          <a href="/api/backup/csv?kind=listening" className="btn-secondary text-xs">
            <Download className="w-4 h-4" /> 匯出聽力紀錄 CSV
          </a>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-3 border-t border-washi-300/70 dark:border-sumi-700">
          <button
            type="button"
            onClick={handleClearRecordings}
            className="btn-secondary text-xs text-clay-500"
          >
            <Trash2 className="w-3.5 h-3.5" /> 刪除全部本機錄音（{recordingCount} 筆）
          </button>
          <button
            type="button"
            onClick={handleClearHistory}
            className="rounded-xl border border-clay-400/60 px-3.5 py-2 text-xs text-clay-500 hover:bg-clay-400/10 inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" /> 清除所有學習紀錄
          </button>
        </div>
      </div>
    </div>
  );
}
