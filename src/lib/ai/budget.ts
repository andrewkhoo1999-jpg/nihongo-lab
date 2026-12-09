import crypto from 'node:crypto';
import { getDb } from '@/lib/db';
import { currentMonthKey, getOrCreateProfile, todayDateKey } from '@/lib/db/repositories';

/**
 * Conservative reference pricing table (USD per unit).
 * All costs computed from this table are explicitly labeled `costStatus: 'estimated'`.
 * Unknown models are labeled `costStatus: 'unknown'` with `estimatedCostUsd: null`.
 */
const LLM_ESTIMATED_PRICE_PER_1M: Record<string, { input: number; output: number }> = {
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-4.1-nano': { input: 0.1, output: 0.4 },
  'gpt-4o': { input: 2.5, output: 10.0 },
  'gemini-4-hydrogen': { input: 0.0, output: 0.0 },
  'gemini-3.8-flash': { input: 0.0, output: 0.0 },
  'gemini-3.6-flash': { input: 0.0, output: 0.0 },
  'gemini-3.5-flash-lite': { input: 0.0, output: 0.0 },
  'qwen/qwen3.8-27b': { input: 0.0, output: 0.0 },
  'openai/gpt-oss-20b': { input: 0.0, output: 0.0 },
  'openai/gpt-oss-120b': { input: 0.0, output: 0.0 },
  'gemini-2.5-flash': { input: 0.15, output: 0.6 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4 },
  'claude-3-5-haiku-latest': { input: 0.8, output: 4.0 },
};

const TTS_ESTIMATED_PRICE_PER_1M_CHARS: Record<string, number> = {
  'tts-1': 15.0,
  'tts-1-hd': 30.0,
  'gpt-4o-mini-tts': 12.0,
  'gemini-3.8-flash-lite-tts': 0.0,
  'gemini-3.8-flash-tts': 0.0,
};

const STT_ESTIMATED_PRICE_PER_MINUTE: Record<string, number> = {
  'whisper-1': 0.006,
  'gpt-4o-mini-transcribe': 0.003,
};

export interface BudgetStatus {
  dailySpentUsd: number;
  monthlySpentUsd: number;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  dailyRatio: number;
  monthlyRatio: number;
  warning: boolean;
  exceeded: boolean;
  warningMessageZh: string | null;
  hasUnknownCostEntries: boolean;
}

export function estimateCostUsd(params: {
  service: 'llm' | 'tts' | 'stt';
  provider: string;
  model: string;
  inputUnits: number;
  outputUnits: number;
  cacheHit: boolean;
}): { estimatedCostUsd: number | null; costStatus: 'estimated' | 'unknown' | 'zero_local' } {
  if (params.cacheHit || params.provider === 'voicevox' || params.provider === 'none') {
    return { estimatedCostUsd: 0, costStatus: 'zero_local' };
  }

  if (params.service === 'llm') {
    const pricing = LLM_ESTIMATED_PRICE_PER_1M[params.model];
    if (!pricing) return { estimatedCostUsd: null, costStatus: 'unknown' };
    const cost =
      (params.inputUnits / 1_000_000) * pricing.input +
      (params.outputUnits / 1_000_000) * pricing.output;
    return { estimatedCostUsd: Number(cost.toFixed(6)), costStatus: 'estimated' };
  }

  if (params.service === 'tts') {
    const per1M = TTS_ESTIMATED_PRICE_PER_1M_CHARS[params.model];
    if (!per1M) return { estimatedCostUsd: null, costStatus: 'unknown' };
    const cost = (params.inputUnits / 1_000_000) * per1M;
    return { estimatedCostUsd: Number(cost.toFixed(6)), costStatus: 'estimated' };
  }

  if (params.service === 'stt') {
    const perMin = STT_ESTIMATED_PRICE_PER_MINUTE[params.model];
    if (!perMin) return { estimatedCostUsd: null, costStatus: 'unknown' };
    const minutes = Math.max(1, params.inputUnits) / 60;
    const cost = minutes * perMin;
    return { estimatedCostUsd: Number(cost.toFixed(6)), costStatus: 'estimated' };
  }

  return { estimatedCostUsd: null, costStatus: 'unknown' };
}

export function logApiUsage(params: {
  service: 'llm' | 'tts' | 'stt';
  provider: string;
  model: string;
  inputUnits: number;
  outputUnits?: number;
  cacheHit?: boolean;
}): void {
  const db = getDb();
  const now = new Date();
  const cacheHit = Boolean(params.cacheHit);
  const { estimatedCostUsd, costStatus } = estimateCostUsd({
    service: params.service,
    provider: params.provider,
    model: params.model,
    inputUnits: params.inputUnits,
    outputUnits: params.outputUnits ?? 0,
    cacheHit,
  });

  db.prepare(
    `INSERT INTO api_usage_logs
     (id, date_key, month_key, service, provider, model, input_units, output_units, cache_hit, estimated_cost_usd, cost_status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `use-${crypto.randomUUID()}`,
    todayDateKey(now),
    currentMonthKey(now),
    params.service,
    params.provider,
    params.model,
    Math.round(params.inputUnits),
    Math.round(params.outputUnits ?? 0),
    cacheHit ? 1 : 0,
    estimatedCostUsd,
    costStatus,
    now.toISOString()
  );
}

export function getBudgetStatus(): BudgetStatus {
  const db = getDb();
  const profile = getOrCreateProfile();
  const dKey = todayDateKey();
  const mKey = currentMonthKey();

  const dailyRow = db
    .prepare(
      'SELECT COALESCE(SUM(estimated_cost_usd), 0) as total FROM api_usage_logs WHERE date_key = ? AND estimated_cost_usd IS NOT NULL'
    )
    .get(dKey) as { total: number };
  const monthlyRow = db
    .prepare(
      'SELECT COALESCE(SUM(estimated_cost_usd), 0) as total FROM api_usage_logs WHERE month_key = ? AND estimated_cost_usd IS NOT NULL'
    )
    .get(mKey) as { total: number };
  const unknownRow = db
    .prepare("SELECT COUNT(*) as cnt FROM api_usage_logs WHERE month_key = ? AND cost_status = 'unknown'")
    .get(mKey) as { cnt: number };

  const dailySpentUsd = Number((dailyRow.total || 0).toFixed(4));
  const monthlySpentUsd = Number((monthlyRow.total || 0).toFixed(4));
  const dailyBudgetUsd = profile.dailyBudgetUsd;
  const monthlyBudgetUsd = profile.monthlyBudgetUsd;
  const dailyRatio = dailyBudgetUsd > 0 ? dailySpentUsd / dailyBudgetUsd : 0;
  const monthlyRatio = monthlyBudgetUsd > 0 ? monthlySpentUsd / monthlyBudgetUsd : 0;

  const exceeded =
    (dailyBudgetUsd > 0 && dailySpentUsd >= dailyBudgetUsd) ||
    (monthlyBudgetUsd > 0 && monthlySpentUsd >= monthlyBudgetUsd);
  const warning = !exceeded && (dailyRatio >= 0.8 || monthlyRatio >= 0.8);

  let warningMessageZh: string | null = null;
  if (exceeded) {
    warningMessageZh =
      '已達您設定的每日或每月估算費用上限，系統已自動停止新的付費 API 請求，您仍可繼續使用已快取與內建教材。';
  } else if (warning) {
    warningMessageZh =
      '本月或今日估算 API 費用已達設定上限的 80% 以上，請留意使用量或於設定頁調整預算上限。';
  }

  return {
    dailySpentUsd,
    monthlySpentUsd,
    dailyBudgetUsd,
    monthlyBudgetUsd,
    dailyRatio: Number(dailyRatio.toFixed(3)),
    monthlyRatio: Number(monthlyRatio.toFixed(3)),
    warning,
    exceeded,
    warningMessageZh,
    hasUnknownCostEntries: unknownRow.cnt > 0,
  };
}

export function listUsageSummary(): {
  budget: BudgetStatus;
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
    createdAt: string;
  }>;
  cacheHitRate: number;
} {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM api_usage_logs ORDER BY created_at DESC LIMIT 50')
    .all() as Record<string, unknown>[];

  const ttsStats = db
    .prepare(
      "SELECT COUNT(*) as total, SUM(cache_hit) as hits FROM api_usage_logs WHERE service = 'tts'"
    )
    .get() as { total: number; hits: number | null };

  return {
    budget: getBudgetStatus(),
    recentLogs: rows.map((r) => ({
      id: String(r.id),
      dateKey: String(r.date_key),
      service: String(r.service),
      provider: String(r.provider),
      model: String(r.model),
      inputUnits: Number(r.input_units),
      outputUnits: Number(r.output_units),
      cacheHit: Number(r.cache_hit) === 1,
      estimatedCostUsd: r.estimated_cost_usd !== null ? Number(r.estimated_cost_usd) : null,
      costStatus: String(r.cost_status),
      createdAt: String(r.created_at),
    })),
    cacheHitRate:
      ttsStats.total > 0 ? Math.round(((ttsStats.hits || 0) / ttsStats.total) * 100) : 0,
  };
}
