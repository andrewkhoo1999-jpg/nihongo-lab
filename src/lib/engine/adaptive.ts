import type {
  DailyDuration,
  ModuleAllocation,
  Zone,
} from '@/lib/types';

export interface ListeningPerformanceSample {
  id: string;
  dateKey: string;
  topicId: string;
  zone: Zone;
  firstBlindSelfRating: number; // 0-100
  firstBlindAccuracy: number;   // 0-100
  retellingScore: number | null; // 0-100
}

export interface AdaptiveThresholds {
  supportBelowPct: number;     // default 50
  stretchUpperPct: number;     // default 70
  optimalUpperPct: number;     // default 90
  minIndependentSessions: number; // default 3
}

export const DEFAULT_ADAPTIVE_THRESHOLDS: AdaptiveThresholds = {
  supportBelowPct: 50,
  stretchUpperPct: 70,
  optimalUpperPct: 90,
  minIndependentSessions: 3,
};

export interface ZoneRecommendation {
  currentZone: Zone;
  recommendedZone: Zone;
  action: 'hold' | 'step_up' | 'step_down' | 'insufficient_evidence';
  band: 'support_needed' | 'stretch' | 'optimal' | 'mastery_candidate' | 'insufficient';
  sampleCount: number;
  averageCompositeScore: number | null;
  rationaleZh: string;
  rationaleJa: string;
}

const ZONE_ORDER: Zone[] = ['zone1', 'zone2', 'zone3', 'zone4'];

export function computeBlindCompositeScore(sample: ListeningPerformanceSample): number {
  if (typeof sample.retellingScore === 'number') {
    return Math.round(
      sample.firstBlindAccuracy * 0.45 +
        sample.firstBlindSelfRating * 0.3 +
        sample.retellingScore * 0.25
    );
  }
  return Math.round(sample.firstBlindAccuracy * 0.6 + sample.firstBlindSelfRating * 0.4);
}

/**
 * Adaptive difficulty rule:
 * - Never upgrades on a single 100% MCQ score.
 * - Never downgrades on a single bad session.
 * - Requires >= minIndependentSessions (default 3) independent samples in the current Zone
 *   (spanning distinct sessions/topics or dates) combining blind Q&A, self-rating, and retelling.
 */
export function evaluateZoneAdaptation(
  currentZone: Zone,
  allSamples: ListeningPerformanceSample[],
  thresholds: AdaptiveThresholds = DEFAULT_ADAPTIVE_THRESHOLDS
): ZoneRecommendation {
  const zoneSamples = allSamples
    .filter((s) => s.zone === currentZone)
    .slice(0, 8);

  // Deduplicate by topicId + dateKey to verify independent tests
  const uniqueKeys = new Set<string>();
  const independentSamples: ListeningPerformanceSample[] = [];
  for (const s of zoneSamples) {
    const key = `${s.dateKey}:${s.topicId}`;
    if (!uniqueKeys.has(key)) {
      uniqueKeys.add(key);
      independentSamples.push(s);
    }
  }

  if (independentSamples.length < thresholds.minIndependentSessions) {
    const partialAvg =
      independentSamples.length > 0
        ? Math.round(
            independentSamples.reduce((acc, s) => acc + computeBlindCompositeScore(s), 0) /
              independentSamples.length
          )
        : null;
    return {
      currentZone,
      recommendedZone: currentZone,
      action: 'insufficient_evidence',
      band: 'insufficient',
      sampleCount: independentSamples.length,
      averageCompositeScore: partialAvg,
      rationaleZh: `目前在 ${currentZone.toUpperCase()} 僅有 ${independentSamples.length} 次獨立無字幕測驗，需至少累積 ${thresholds.minIndependentSessions} 次獨立紀錄（含自評與細節/重述）才會調整難度，避免單次表現影響判斷。`,
      rationaleJa: `${currentZone.toUpperCase()} の独立リスニング記録が ${independentSamples.length} 回のため、少なくとも ${thresholds.minIndependentSessions} 回の結果を確認してから難易度を調整します。`,
    };
  }

  const recentWindow = independentSamples.slice(0, 5);
  const scores = recentWindow.map(computeBlindCompositeScore);
  const avg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  const lastThree = scores.slice(0, thresholds.minIndependentSessions);
  const currentIdx = ZONE_ORDER.indexOf(currentZone);

  // Sustained > 90% across latest >= 3 independent sessions AND average > 90%
  if (
    avg > thresholds.optimalUpperPct &&
    lastThree.every((sc) => sc > thresholds.optimalUpperPct) &&
    currentIdx < ZONE_ORDER.length - 1
  ) {
    const nextZone = ZONE_ORDER[currentIdx + 1];
    return {
      currentZone,
      recommendedZone: nextZone,
      action: 'step_up',
      band: 'mastery_candidate',
      sampleCount: recentWindow.length,
      averageCompositeScore: avg,
      rationaleZh: `近 ${recentWindow.length} 次獨立無字幕綜合表現平均 ${avg}%，且最近連續 ${thresholds.minIndependentSessions} 次穩定超過 ${thresholds.optimalUpperPct}%，建議逐步進階至 ${nextZone.toUpperCase()}。`,
      rationaleJa: `直近 ${recentWindow.length} 回の字幕なし総合理解度が平均 ${avg}% で安定しているため、${nextZone.toUpperCase()} への段階的なステップアップをおすすめします。`,
    };
  }

  // Sustained < 50% across latest >= 3 independent sessions
  if (
    avg < thresholds.supportBelowPct &&
    lastThree.every((sc) => sc < thresholds.supportBelowPct) &&
    currentIdx > 0
  ) {
    const prevZone = ZONE_ORDER[currentIdx - 1];
    return {
      currentZone,
      recommendedZone: prevZone,
      action: 'step_down',
      band: 'support_needed',
      sampleCount: recentWindow.length,
      averageCompositeScore: avg,
      rationaleZh: `近 ${thresholds.minIndependentSessions} 次獨立無字幕理解率皆低於 ${thresholds.supportBelowPct}%（平均 ${avg}%），建議暫時降階至 ${prevZone.toUpperCase()} 並加強自然口語補強。`,
      rationaleJa: `直近 ${thresholds.minIndependentSessions} 回の字幕なし理解度が ${thresholds.supportBelowPct}% 未満（平均 ${avg}%）のため、一度 ${prevZone.toUpperCase()} で土台を固めることをおすすめします。`,
    };
  }

  if (avg < thresholds.supportBelowPct) {
    return {
      currentZone,
      recommendedZone: currentZone,
      action: 'hold',
      band: 'support_needed',
      sampleCount: recentWindow.length,
      averageCompositeScore: avg,
      rationaleZh: `近期平均無字幕理解率為 ${avg}%（偏低），先維持 ${currentZone.toUpperCase()} 並提供單句慢速循環與補強練習，持續觀察不急於降級。`,
      rationaleJa: `平均 ${avg}% とやや難しめですが、単発の揺れを考慮し ${currentZone.toUpperCase()} を維持しつつ補強を行います。`,
    };
  }

  if (avg < thresholds.stretchUpperPct) {
    return {
      currentZone,
      recommendedZone: currentZone,
      action: 'hold',
      band: 'stretch',
      sampleCount: recentWindow.length,
      averageCompositeScore: avg,
      rationaleZh: `近期平均無字幕表現 ${avg}%，屬於「有挑戰性的訓練區（50–70%）」，維持 ${currentZone.toUpperCase()} 並搭配口語省略與條件句補強。`,
      rationaleJa: `平均 ${avg}% でチャレンジ領域（50〜70%）です。現在の ${currentZone.toUpperCase()} を継続しましょう。`,
    };
  }

  return {
    currentZone,
    recommendedZone: currentZone,
    action: 'hold',
    band: 'optimal',
    sampleCount: recentWindow.length,
    averageCompositeScore: avg,
    rationaleZh: `近期平均無字幕表現 ${avg}%，穩定落在主要可理解輸入區（70–90%），非常適合持續深化 ${currentZone.toUpperCase()}。`,
    rationaleJa: `平均 ${avg}% で最適な学習ゾーン（70〜90%）に収まっています。${currentZone.toUpperCase()} を中心に進めましょう。`,
  };
}

/**
 * Default daily allocations from Section 6:
 * - 20 min: Listening 6, Vocab 3, Shadowing 3, Speaking 6, Review 2
 * - 30 min: Listening 8, Vocab 5, Shadowing 5, Speaking 8, Review 4
 * - 40 min: Listening 12, Vocab 5, Shadowing 7, Speaking 12, Review 4
 *
 * Adaptively shifts up to 2 minutes toward recent listening/speaking/review bottlenecks
 * while ALWAYS preserving listening and speaking modules.
 */
export function computeDailyModuleAllocation(
  durationMinutes: DailyDuration,
  signals: {
    recentBlindListeningAvg: number | null;
    recentSpeakingCompletionRate: number | null;
    dueReviewCount: number;
  }
): ModuleAllocation {
  const baseMap: Record<DailyDuration, Omit<ModuleAllocation, 'rationaleZh'>> = {
    20: { listening: 6, vocabulary: 3, shadowing: 3, speaking: 6, review: 2 },
    30: { listening: 8, vocabulary: 5, shadowing: 5, speaking: 8, review: 4 },
    40: { listening: 12, vocabulary: 5, shadowing: 7, speaking: 12, review: 4 },
  };

  const alloc = { ...baseMap[durationMinutes] };
  const notes: string[] = [];

  if (signals.recentBlindListeningAvg !== null && signals.recentBlindListeningAvg < 60 && alloc.vocabulary > 2) {
    alloc.listening += 1;
    alloc.vocabulary -= 1;
    notes.push('近期無字幕聽力偏挑戰，增加自然聽力比重');
  }

  if (
    signals.recentSpeakingCompletionRate !== null &&
    signals.recentSpeakingCompletionRate < 0.7 &&
    alloc.shadowing > 2
  ) {
    alloc.speaking += 1;
    alloc.shadowing -= 1;
    notes.push('加強 AI 情境口說實戰時間');
  }

  if (signals.dueReviewCount >= 12 && alloc.vocabulary > 2) {
    alloc.review += 1;
    alloc.vocabulary -= 1;
    notes.push(`待複習表達達 ${signals.dueReviewCount} 筆，增加個人弱點複習時間`);
  }

  return {
    ...alloc,
    rationaleZh:
      notes.length > 0
        ? `依最近學習紀錄動態微調：${notes.join('；')}。`
        : `採用 ${durationMinutes} 分鐘標準平衡配置，同時保留自然聽力與 AI 口說核心訓練。`,
  };
}

export function getTargetConversationTurns(durationMinutes: DailyDuration): number {
  if (durationMinutes === 20) return 4;
  if (durationMinutes === 30) return 6;
  return 8;
}

export function getCompanionZones(primaryZone: Zone): {
  reinforcementZone: Zone;
  challengeZone: Zone;
} {
  const idx = ZONE_ORDER.indexOf(primaryZone);
  return {
    reinforcementZone: ZONE_ORDER[Math.max(0, idx - 1)],
    challengeZone: ZONE_ORDER[Math.min(ZONE_ORDER.length - 1, idx + 1)],
  };
}
