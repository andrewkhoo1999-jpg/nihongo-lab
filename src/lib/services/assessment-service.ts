import {
  getOrCreateProfile,
  listGrammarWeaknesses,
  listImmersionItems,
  listListeningAttempts,
  listSpeakingSessions,
  listStudySessions,
  listVocabItems,
  listWeeklyAssessments,
} from '@/lib/db/repositories';
import {
  computeBlindCompositeScore,
  evaluateZoneAdaptation,
  getCompanionZones,
} from '@/lib/engine/adaptive';
import { DIAGNOSTIC_TASKS } from '@/lib/curriculum/diagnostic-bank';
import type { SkillBaselines, Zone } from '@/lib/types';

export interface DiagnosticSubmission {
  answers: Record<
    string,
    {
      selectedIndex?: number;
      selfRatingPct?: number;
      spokenTextJa?: string;
      retellingNote?: string;
    }
  >;
}

/**
 * Evaluates initial 9-skill diagnostic honestly without substituting JLPT N2 scores for
 * actual real-time listening or speaking performance (Section 5).
 */
export function scoreDiagnostic(submission: DiagnosticSubmission): {
  baselines: SkillBaselines;
  recommendedPrimaryZone: Zone;
  reinforcementZone: Zone;
  challengeZone: Zone;
  summaryZh: string;
} {
  const baselines: SkillBaselines = {
    naturalListening: null,
    fastSpokenListening: null,
    longSentenceConditionals: null,
    colloquialIdioms: null,
    grammarGaps: null,
    vocabReadingVsAudio: null,
    instantSpokenResponse: null,
    freeNarration: null,
    roleplayCommunication: null,
  };

  for (const task of DIAGNOSTIC_TASKS) {
    const ans = submission.answers[task.id];
    if (!ans) continue;

    if (task.kind === 'blind_listening' || task.kind === 'audio_vs_reading') {
      const correct = ans.selectedIndex === task.correctIndex ? 100 : 25;
      const selfPct = typeof ans.selfRatingPct === 'number' ? ans.selfRatingPct : 50;
      // Blend accuracy and blind self-rating so lucky MCQ guesses do not overstate real listening
      baselines[task.skillKey] = Math.round(correct * 0.55 + selfPct * 0.45);
    } else {
      const text = (ans.spokenTextJa || '').trim();
      if (!text) {
        baselines[task.skillKey] = 0;
        continue;
      }
      const lenScore = Math.min(60, Math.round((text.length / 45) * 60));
      const kwMatches = (task.expectedKeywordsJa || []).filter((kw) => text.includes(kw)).length;
      const kwScore = Math.min(40, kwMatches * 14);
      const selfBonus = typeof ans.selfRatingPct === 'number' ? Math.round(ans.selfRatingPct * 0.15) : 0;
      baselines[task.skillKey] = Math.min(95, Math.round((lenScore + kwScore) * 0.85 + selfBonus));
    }
  }

  // Default start is Zone 2 Normal Native unless diagnostic clearly warrants Zone 1 or Zone 3
  const listeningKeys: Array<keyof SkillBaselines> = [
    'naturalListening',
    'fastSpokenListening',
    'longSentenceConditionals',
    'colloquialIdioms',
  ];
  const listeningVals = listeningKeys
    .map((k) => baselines[k])
    .filter((v): v is number => typeof v === 'number');

  const avgListening =
    listeningVals.length > 0
      ? Math.round(listeningVals.reduce((a, b) => a + b, 0) / listeningVals.length)
      : 65;

  let recommendedPrimaryZone: Zone = 'zone2';
  if (listeningVals.length >= 3 && avgListening < 48) {
    recommendedPrimaryZone = 'zone1';
  } else if (
    listeningVals.length >= 3 &&
    avgListening >= 88 &&
    (baselines.fastSpokenListening ?? 0) >= 85
  ) {
    recommendedPrimaryZone = 'zone3';
  }

  const { reinforcementZone, challengeZone } = getCompanionZones(recommendedPrimaryZone);

  const spokenVals = [
    baselines.instantSpokenResponse,
    baselines.freeNarration,
    baselines.roleplayCommunication,
  ].filter((v): v is number => typeof v === 'number');
  const avgSpoken =
    spokenVals.length > 0
      ? Math.round(spokenVals.reduce((a, b) => a + b, 0) / spokenVals.length)
      : null;

  const summaryZh =
    `診斷已完成（已測 ${Object.values(baselines).filter((v) => v !== null).length}/9 項）。` +
    `主要學習起點建議為 ${recommendedPrimaryZone.toUpperCase()}（搭配 ${reinforcementZone.toUpperCase()} 補強與 ${challengeZone.toUpperCase()} 挑戰）。` +
    (avgSpoken !== null
      ? `口說基準初測約 ${avgSpoken} 分（依實際即時回答與敘述建立，未直接套用 JLPT N2 分數）。`
      : '口說項目尚未完整作答，後續將於 AI 口說模組持續建立基準。');

  return {
    baselines,
    recommendedPrimaryZone,
    reinforcementZone,
    challengeZone,
    summaryZh,
  };
}

/**
 * Computes strictly real progress metrics separated by Zone (Section 16).
 * Never generates fake historical data when records are sparse.
 */
export function buildProgressAnalytics() {
  const profile = getOrCreateProfile();
  const listeningAttempts = listListeningAttempts(100);
  const speakingSessions = listSpeakingSessions(100);
  const vocabItems = listVocabItems();
  const grammarWeaknesses = listGrammarWeaknesses();
  const immersionItems = listImmersionItems();
  const studySessions = listStudySessions(60);
  const weeklyAssessments = listWeeklyAssessments(12);

  // Study minutes by date (last 14 days with actual activity)
  const minutesByDateMap = new Map<string, number>();
  for (const s of studySessions) {
    const prev = minutesByDateMap.get(s.dateKey) || 0;
    minutesByDateMap.set(s.dateKey, prev + s.durationSeconds / 60);
  }
  const dailyMinutesSeries = Array.from(minutesByDateMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([dateKey, mins]) => ({ dateKey, minutes: Number(mins.toFixed(1)) }));

  const now = Date.now();
  const last7DaysMinutes = Number(
    studySessions
      .filter((s) => now - new Date(s.createdAt).getTime() <= 7 * 86400_000)
      .reduce((acc, s) => acc + s.durationSeconds / 60, 0)
      .toFixed(1)
  );

  // Listening trends strictly separated by Zone (never mixed across difficulties!)
  const zones: Zone[] = ['zone1', 'zone2', 'zone3', 'zone4'];
  const listeningByZone = Object.fromEntries(
    zones.map((z) => {
      const rows = listeningAttempts
        .filter((a) => a.zone === z)
        .reverse()
        .map((a) => ({
          id: a.id,
          dateKey: a.createdAt.slice(0, 10),
          topicId: a.topicId,
          firstBlindAccuracy: a.firstBlindAccuracy,
          firstBlindSelfRating: a.firstBlindSelfRating,
          relistenSelfRating: a.relistenSelfRating,
          postTranscriptSelfRating: a.postTranscriptSelfRating,
          retellingScore: a.retellingScore,
        }));
      const avgBlindAccuracy =
        rows.length > 0
          ? Math.round(rows.reduce((s, r) => s + r.firstBlindAccuracy, 0) / rows.length)
          : null;
      const avgBlindSelf =
        rows.length > 0
          ? Math.round(rows.reduce((s, r) => s + r.firstBlindSelfRating, 0) / rows.length)
          : null;
      return [
        z,
        {
          count: rows.length,
          avgBlindAccuracy,
          avgBlindSelf,
          trend: rows.slice(-12),
        },
      ];
    })
  );

  const adaptation = evaluateZoneAdaptation(
    profile.currentZone,
    listeningAttempts.map((a) => ({
      id: a.id,
      dateKey: a.createdAt.slice(0, 10),
      topicId: a.topicId,
      zone: a.zone,
      firstBlindSelfRating: a.firstBlindSelfRating,
      firstBlindAccuracy: a.firstBlindAccuracy,
      retellingScore: a.retellingScore,
    }))
  );

  // Speaking stats
  const totalSpeakingMinutes = Number(
    (
      speakingSessions.reduce((acc, s) => acc + s.durationSeconds, 0) / 60
    ).toFixed(1)
  );
  const completedRoleplays = speakingSessions.filter(
    (s) => s.practiceType === 'roleplay' && s.status === 'completed'
  );
  const taskSuccessCount = completedRoleplays.filter((s) => s.taskCompleted).length;

  // Error frequency across speaking sessions
  const errorCounts = new Map<string, number>();
  for (const s of speakingSessions) {
    for (const e of s.feedback?.trueErrors || []) {
      const key = e.grammarPattern || e.issueZh.slice(0, 28);
      errorCounts.set(key, (errorCounts.get(key) || 0) + 1);
    }
  }
  const topRecurringErrors = Array.from(errorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([pattern, count]) => ({ pattern, count }));

  // 4-dimensional vocab summary
  const vocabSummary = {
    total: vocabItems.length,
    activeVocabCount: vocabItems.filter((v) => v.isActiveVocab).length,
    avgReading:
      vocabItems.length > 0
        ? Math.round(
            vocabItems.reduce((s, v) => s + v.dimensions.reading.score, 0) / vocabItems.length
          )
        : null,
    avgListening:
      vocabItems.length > 0
        ? Math.round(
            vocabItems.reduce((s, v) => s + v.dimensions.listening.score, 0) / vocabItems.length
          )
        : null,
    avgInstantUnderstanding:
      vocabItems.length > 0
        ? Math.round(
            vocabItems.reduce((s, v) => s + v.dimensions.instantUnderstanding.score, 0) /
              vocabItems.length
          )
        : null,
    avgActiveSpeaking:
      vocabItems.length > 0
        ? Math.round(
            vocabItems.reduce((s, v) => s + v.dimensions.activeSpeaking.score, 0) /
              vocabItems.length
          )
        : null,
  };

  // Weekly check-in eligibility (every 7 days)
  const lastWeekly = weeklyAssessments.find((w) => w.status === 'completed');
  const daysSinceLastWeekly = lastWeekly?.completedAt
    ? Math.floor((now - new Date(lastWeekly.completedAt).getTime()) / 86400_000)
    : null;
  const weeklyDue = daysSinceLastWeekly === null || daysSinceLastWeekly >= 7;

  return {
    currentZone: profile.currentZone,
    adaptation,
    studyTime: {
      last7DaysMinutes,
      totalSessions: studySessions.length,
      dailySeries: dailyMinutesSeries,
    },
    listeningByZone,
    speaking: {
      totalSessions: speakingSessions.length,
      totalMinutes: totalSpeakingMinutes,
      completedRoleplays: completedRoleplays.length,
      taskSuccessCount,
      topRecurringErrors,
    },
    vocabulary: vocabSummary,
    grammar: {
      total: grammarWeaknesses.length,
      active: grammarWeaknesses.filter((g) => g.status === 'active').length,
      improving: grammarWeaknesses.filter((g) => g.status === 'improving').length,
      mastered: grammarWeaknesses.filter((g) => g.status === 'mastered').length,
    },
    immersion: {
      totalMediaItems: immersionItems.length,
      withComprehensionRecord: immersionItems.filter((i) => i.unassistedComprehensionPct !== null)
        .length,
      avgUnassistedPct: (() => {
        const rated = immersionItems.filter((i) => i.unassistedComprehensionPct !== null);
        if (rated.length === 0) return null;
        return Math.round(
          rated.reduce((s, i) => s + (i.unassistedComprehensionPct || 0), 0) / rated.length
        );
      })(),
    },
    weeklyCheckIn: {
      due: weeklyDue,
      daysSinceLastWeekly,
      completedCount: weeklyAssessments.filter((w) => w.status === 'completed').length,
    },
  };
}

/**
 * Generates an honest 4-week Monthly Capability Report (Section 17).
 * Explicitly flags conclusions that lack sufficient empirical evidence.
 */
export function buildMonthlyCapabilityReport() {
  const analytics = buildProgressAnalytics();
  const profile = getOrCreateProfile();
  const vocabItems = listVocabItems();
  const grammarWeaknesses = listGrammarWeaknesses();
  const listeningAttempts = listListeningAttempts(60).filter(
    (a) => Date.now() - new Date(a.createdAt).getTime() <= 30 * 86400_000
  );
  const speakingSessions = listSpeakingSessions(60).filter(
    (s) => Date.now() - new Date(s.createdAt).getTime() <= 30 * 86400_000
  );

  const observableProgress: string[] = [];
  const stillUnstable: string[] = [];
  const insufficientEvidence: string[] = [];
  const nextMonthPriorities: string[] = [];

  if (listeningAttempts.length >= 4) {
    const ordered = [...listeningAttempts].reverse();
    const half = Math.floor(ordered.length / 2);
    const earlyAvg = Math.round(
      ordered.slice(0, half).reduce((s, a) => s + computeBlindCompositeScore({
        id: a.id,
        dateKey: a.createdAt.slice(0, 10),
        topicId: a.topicId,
        zone: a.zone,
        firstBlindSelfRating: a.firstBlindSelfRating,
        firstBlindAccuracy: a.firstBlindAccuracy,
        retellingScore: a.retellingScore,
      }), 0) / half
    );
    const lateAvg = Math.round(
      ordered.slice(half).reduce((s, a) => s + computeBlindCompositeScore({
        id: a.id,
        dateKey: a.createdAt.slice(0, 10),
        topicId: a.topicId,
        zone: a.zone,
        firstBlindSelfRating: a.firstBlindSelfRating,
        firstBlindAccuracy: a.firstBlindAccuracy,
        retellingScore: a.retellingScore,
      }), 0) / (ordered.length - half)
    );
    if (lateAvg >= earlyAvg + 5) {
      observableProgress.push(
        `近 30 天無字幕聽力綜合表現由前期平均 ${earlyAvg}% 提升至後期 ${lateAvg}%（樣本數 ${listeningAttempts.length} 次）。`
      );
    } else {
      stillUnstable.push(
        `近 30 天無字幕聽力綜合表現維持在 ${lateAvg}% 左右（前期 ${earlyAvg}%），尚未出現穩定突破。`
      );
    }
  } else {
    insufficientEvidence.push(
      `近 30 天獨立聽力紀錄僅 ${listeningAttempts.length} 次（需至少 4 次以上才足以評估聽力趨勢）。`
    );
  }

  if (speakingSessions.length >= 3) {
    const completed = speakingSessions.filter((s) => s.status === 'completed');
    const successRate =
      completed.length > 0
        ? Math.round((completed.filter((s) => s.taskCompleted).length / completed.length) * 100)
        : null;
    if (successRate !== null && successRate >= 75) {
      observableProgress.push(`情境口說任務完成率達 ${successRate}%（共完成 ${completed.length} 場）。`);
    } else if (successRate !== null) {
      stillUnstable.push(`情境口說任務完成率為 ${successRate}%，面對臨時追問仍可再加強。`);
    }
  } else {
    insufficientEvidence.push(
      `近 30 天口說對話紀錄僅 ${speakingSessions.length} 次（尚不足以判斷長期口說流暢度變化）。`
    );
  }

  const activeVocabList = vocabItems.filter((v) => v.isActiveVocab);
  if (activeVocabList.length > 0) {
    observableProgress.push(
      `已有 ${activeVocabList.length} 個自然表達通過跨日跨情境口說驗證，晉升為主動詞彙。`
    );
  } else {
    insufficientEvidence.push('目前尚無詞彙完成「跨日跨情境主動口說驗證」，請持續於複習與口說模組輸出。');
  }

  const activeGrammar = grammarWeaknesses.filter((g) => g.status === 'active');
  if (activeGrammar.length > 0) {
    stillUnstable.push(
      `仍有 ${activeGrammar.length} 項活躍文法弱點（如：${activeGrammar
        .slice(0, 3)
        .map((g) => g.patternJa)
        .join('、')}）。`
    );
    nextMonthPriorities.push(`針對「${activeGrammar[0].patternJa}」進行聽覺辨識與情境口說反覆運用。`);
  }

  if (analytics.immersion.totalMediaItems === 0) {
    nextMonthPriorities.push('於 Immersion Library 匯入 1–2 集真人日劇或生活 Podcast 逐字稿，建立真實母語輸入基準。');
  } else {
    nextMonthPriorities.push('持續以真實日劇／Podcast 訓練無字幕理解，將聽不懂的單句直接加入四維度複習。');
  }

  nextMonthPriorities.push(
    analytics.adaptation.action === 'step_up'
      ? `可開始將部分課程提升至 ${analytics.adaptation.recommendedZone.toUpperCase()} 挑戰。`
      : `穩固 ${profile.currentZone.toUpperCase()} 的無字幕即時理解與口頭重述速度。`
  );

  return {
    generatedAt: new Date().toISOString(),
    periodDays: 30,
    currentZone: profile.currentZone,
    difficultyRecommendation: analytics.adaptation,
    observableProgress,
    stillUnstable,
    activeVocabularyPromoted: activeVocabList.map((v) => ({
      expressionJa: v.expressionJa,
      readingHiragana: v.readingHiragana,
      meaningZh: v.meaningZh,
    })),
    nextMonthPriorities,
    insufficientEvidence,
  };
}
