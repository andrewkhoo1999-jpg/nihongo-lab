import type {
  DimensionProgress,
  VocabDimensionKey,
  VocabItem,
} from '@/lib/types';

export type ReviewModality =
  | 'listening_meaning'
  | 'contextual_cloze'
  | 'unprompted_spoken'
  | 'sentence_creation'
  | 'cross_context_reuse'
  | 'flashcard';

export type ReviewQuality = 'again' | 'hard' | 'good' | 'easy';

export function createInitialDimensionProgress(
  dueAtIso: string,
  initialScore = 15
): DimensionProgress {
  return {
    score: initialScore,
    intervalDays: 0,
    easeFactor: 2.3,
    nextReviewAt: dueAtIso,
    successCount: 0,
    failCount: 0,
    lastReviewedAt: null,
  };
}

function addHoursIso(baseIso: string, hours: number): string {
  const dt = new Date(baseIso);
  dt.setTime(dt.getTime() + hours * 60 * 60 * 1000);
  return dt.toISOString();
}

export function createInitialDimensions(
  nowIso: string,
  initialReadingScore = 30
): VocabItem['dimensions'] {
  // Stagger the 4 dimensions across separate days so a single expression NEVER
  // appears 4 times back-to-back in short-term memory:
  // Day 0: listening -> Day 1: instantUnderstanding -> Day 2: activeSpeaking -> Day 3: reading
  return {
    listening: createInitialDimensionProgress(nowIso, 10),
    instantUnderstanding: createInitialDimensionProgress(addHoursIso(nowIso, 24), 10),
    activeSpeaking: createInitialDimensionProgress(addHoursIso(nowIso, 48), 5),
    reading: createInitialDimensionProgress(addHoursIso(nowIso, 72), initialReadingScore),
  };
}

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(baseIso);
  dt.setTime(dt.getTime() + Math.max(0.25, days) * 24 * 60 * 60 * 1000);
  return dt.toISOString();
}

/**
 * Updates ONLY the targeted mastery dimension.
 * Passing a reading check NEVER inflates listening, instantUnderstanding, or activeSpeaking.
 */
export function updateVocabDimension(
  item: VocabItem,
  dimension: VocabDimensionKey,
  quality: ReviewQuality,
  contextTag: string,
  nowIso: string = new Date().toISOString()
): VocabItem {
  const prev = item.dimensions[dimension];
  let nextEase = prev.easeFactor;
  let nextInterval = prev.intervalDays;
  let nextScore = prev.score;
  let successCount = prev.successCount;
  let failCount = prev.failCount;

  if (quality === 'again') {
    failCount += 1;
    nextEase = Math.max(1.3, Number((prev.easeFactor - 0.2).toFixed(2)));
    nextInterval = 0.5;
    nextScore = Math.max(0, prev.score - 18);
  } else if (quality === 'hard') {
    successCount += 1;
    nextEase = Math.max(1.3, Number((prev.easeFactor - 0.08).toFixed(2)));
    nextInterval = prev.intervalDays <= 0 ? 1 : Math.max(1, Number((prev.intervalDays * 1.2).toFixed(1)));
    nextScore = Math.min(100, prev.score + 8);
  } else if (quality === 'good') {
    successCount += 1;
    nextEase = Math.min(2.8, Number((prev.easeFactor + 0.02).toFixed(2)));
    if (prev.intervalDays < 1) nextInterval = 1;
    else if (prev.intervalDays < 3) nextInterval = 3;
    else nextInterval = Math.min(90, Number((prev.intervalDays * nextEase).toFixed(1)));
    nextScore = Math.min(100, prev.score + 18);
  } else {
    // easy
    successCount += 1;
    nextEase = Math.min(3.0, Number((prev.easeFactor + 0.1).toFixed(2)));
    if (prev.intervalDays < 1) nextInterval = 3;
    else nextInterval = Math.min(120, Number((prev.intervalDays * nextEase * 1.25).toFixed(1)));
    nextScore = Math.min(100, prev.score + 24);
  }

  const updatedDimension: DimensionProgress = {
    score: Math.round(nextScore),
    intervalDays: nextInterval,
    easeFactor: nextEase,
    nextReviewAt: addDaysIso(nowIso, nextInterval),
    successCount,
    failCount,
    lastReviewedAt: nowIso,
  };

  const nextDimensions: VocabItem['dimensions'] = {
    ...item.dimensions,
    [dimension]: updatedDimension,
  };

  // Sibling Burying (Anti-short-term-memory interference):
  // Reviewing ANY dimension of an expression buries its other 3 sibling dimensions until at least
  // +18 hours later (next day), so the learner NEVER sees the same word back-to-back in one session!
  const siblingCooldownIso = addHoursIso(nowIso, quality === 'again' ? 12 : 18);
  const allDimKeys: VocabDimensionKey[] = [
    'reading',
    'listening',
    'instantUnderstanding',
    'activeSpeaking',
  ];
  for (const siblingKey of allDimKeys) {
    if (siblingKey === dimension) continue;
    const sibling = nextDimensions[siblingKey];
    if (sibling.nextReviewAt < siblingCooldownIso) {
      nextDimensions[siblingKey] = {
        ...sibling,
        nextReviewAt: siblingCooldownIso,
      };
    }
  }

  // Track cross-date and cross-context active speaking verification
  const dateKey = nowIso.slice(0, 10);
  const activeUseDates = [...item.activeUseDates];
  const activeUseContexts = [...item.activeUseContexts];

  if (dimension === 'activeSpeaking' && quality !== 'again') {
    if (!activeUseDates.includes(dateKey)) activeUseDates.push(dateKey);
    if (contextTag && !activeUseContexts.includes(contextTag)) activeUseContexts.push(contextTag);
  }

  // Active vocabulary requires activeSpeaking >= 75 AND verified across >= 2 distinct dates & >= 2 contexts
  const isActiveVocab =
    nextDimensions.activeSpeaking.score >= 75 &&
    activeUseDates.length >= 2 &&
    activeUseContexts.length >= 2;

  // Overall next review date is the earliest due timestamp across the 4 dimensions
  const earliestNextReview = Object.values(nextDimensions)
    .map((d) => d.nextReviewAt)
    .sort()[0];

  return {
    ...item,
    dimensions: nextDimensions,
    activeUseDates,
    activeUseContexts,
    isActiveVocab,
    lastReviewedAt: nowIso,
    nextReviewAt: earliestNextReview,
  };
}

/**
 * Selects which dimension and review modality to present next, prioritizing
 * listening and activeSpeaking weaknesses rather than endless passive reading flashcards.
 */
export function selectNextReviewTask(item: VocabItem, nowIso: string = new Date().toISOString()): {
  dimension: VocabDimensionKey;
  modality: ReviewModality;
  reasonZh: string;
} {
  const entries: Array<{ key: VocabDimensionKey; prog: DimensionProgress; weight: number }> = [
    { key: 'listening', prog: item.dimensions.listening, weight: 1.25 },
    { key: 'activeSpeaking', prog: item.dimensions.activeSpeaking, weight: 1.2 },
    { key: 'instantUnderstanding', prog: item.dimensions.instantUnderstanding, weight: 1.1 },
    { key: 'reading', prog: item.dimensions.reading, weight: 0.85 },
  ];

  // Prioritize due dimensions first, then lowest weighted score
  entries.sort((a, b) => {
    const aDue = a.prog.nextReviewAt <= nowIso ? 0 : 1;
    const bDue = b.prog.nextReviewAt <= nowIso ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    return a.prog.score / a.weight - b.prog.score / b.weight;
  });

  const chosen = entries[0].key;
  if (chosen === 'listening') {
    return {
      dimension: 'listening',
      modality: 'listening_meaning',
      reasonZh: '聽覺辨識仍低於目標，先不顯示文字、純聽語音辨義。',
    };
  }
  if (chosen === 'instantUnderstanding') {
    return {
      dimension: 'instantUnderstanding',
      modality: 'contextual_cloze',
      reasonZh: '訓練在自然語境中快速理解與補完表達。',
    };
  }
  if (chosen === 'activeSpeaking') {
    const modalities: ReviewModality[] = [
      'unprompted_spoken',
      'sentence_creation',
      'cross_context_reuse',
    ];
    const pick = modalities[(item.dimensions.activeSpeaking.successCount + item.dimensions.activeSpeaking.failCount) % modalities.length];
    return {
      dimension: 'activeSpeaking',
      modality: pick,
      reasonZh: '看得懂不等於說得出，練習在無提示情境主動口說使用。',
    };
  }
  return {
    dimension: 'reading',
    modality: 'flashcard',
    reasonZh: '快速確認閱讀辨識與語氣差異。',
  };
}

/**
 * Throttles daily new expression intake when review backlog builds up (Section 12).
 */
export function computeAllowedNewExpressionsToday(
  configuredLimit: number,
  dueReviewCount: number
): { allowed: number; throttled: boolean; reasonZh: string } {
  if (dueReviewCount >= 25) {
    return {
      allowed: 0,
      throttled: true,
      reasonZh: `待複習表達已達 ${dueReviewCount} 筆，今日暫停新增，優先消化既有複習項目。`,
    };
  }
  if (dueReviewCount >= 15) {
    const reduced = Math.max(1, Math.min(2, configuredLimit));
    return {
      allowed: reduced,
      throttled: true,
      reasonZh: `待複習表達達 ${dueReviewCount} 筆，今日自動節流為最多新增 ${reduced} 個重點表達。`,
    };
  }
  return {
    allowed: configuredLimit,
    throttled: false,
    reasonZh: `複習負載健康，今日可深度學習最多 ${configuredLimit} 個自然表達。`,
  };
}
