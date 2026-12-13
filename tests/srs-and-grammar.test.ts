import { describe, expect, it } from 'vitest';
import {
  computeAllowedNewExpressionsToday,
  createInitialDimensions,
  updateVocabDimension,
} from '@/lib/engine/srs';
import { recordGrammarPracticeOutcome } from '@/lib/engine/grammar-graph';
import type { GrammarWeakness, VocabItem } from '@/lib/types';

function makeVocab(): VocabItem {
  const now = '2026-12-01T00:00:00.000Z';
  return {
    id: 'v-1',
    expressionJa: '助かります',
    readingHiragana: 'たすかります',
    meaningZh: '幫大忙了',
    exampleJa: '荷物を運んでいただけるんですか。助かります。',
    exampleReading: 'にもつをはこんでいただけるんですか。たすかります。',
    exampleZh: '您願意幫忙搬行李嗎？幫大忙了。',
    contextNoteZh: '自然感謝語',
    register: 'polite',
    sourceType: 'daily_listening',
    sourceLabel: '飯店入住',
    firstLearnedAt: now,
    lastReviewedAt: null,
    nextReviewAt: now,
    dimensions: createInitialDimensions(now, 30),
    activeUseDates: [],
    activeUseContexts: [],
    isActiveVocab: false,
  };
}

describe('4-Dimensional SRS & Grammar Graph', () => {
  it('keeps reading mastery strictly isolated from listening and activeSpeaking', () => {
    const item = makeVocab();
    const afterReading = updateVocabDimension(
      item,
      'reading',
      'easy',
      'flashcard',
      '2026-12-01T01:00:00.000Z'
    );
    expect(afterReading.dimensions.reading.score).toBeGreaterThan(item.dimensions.reading.score);
    expect(afterReading.dimensions.listening.score).toBe(item.dimensions.listening.score);
    expect(afterReading.dimensions.activeSpeaking.score).toBe(item.dimensions.activeSpeaking.score);
    expect(afterReading.isActiveVocab).toBe(false);
  });

  it('staggers initial 4 dimensions and buries sibling dimensions for >= 18h after any review', () => {
    const now = '2026-12-01T00:00:00.000Z';
    const item = makeVocab();
    // Initial schedule: only listening is due immediately; others are staggered across days 1-3
    expect(item.dimensions.listening.nextReviewAt).toBe(now);
    expect(item.dimensions.instantUnderstanding.nextReviewAt > now).toBe(true);
    expect(item.dimensions.activeSpeaking.nextReviewAt > item.dimensions.instantUnderstanding.nextReviewAt).toBe(true);
    expect(item.dimensions.reading.nextReviewAt > item.dimensions.activeSpeaking.nextReviewAt).toBe(true);

    // Even if all 4 dimensions were already overdue, reviewing ONE buries the other 3 by >= 18h
    const allDue: VocabItem = {
      ...item,
      dimensions: {
        reading: { ...item.dimensions.reading, nextReviewAt: now },
        listening: { ...item.dimensions.listening, nextReviewAt: now },
        instantUnderstanding: { ...item.dimensions.instantUnderstanding, nextReviewAt: now },
        activeSpeaking: { ...item.dimensions.activeSpeaking, nextReviewAt: now },
      },
    };
    const reviewedAt = '2026-12-05T10:00:00.000Z';
    const after = updateVocabDimension(allDue, 'activeSpeaking', 'good', 'unprompted_spoken', reviewedAt);
    const minNext = new Date('2026-12-06T04:00:00.000Z').toISOString(); // +18h
    expect(after.dimensions.listening.nextReviewAt >= minNext).toBe(true);
    expect(after.dimensions.instantUnderstanding.nextReviewAt >= minNext).toBe(true);
    expect(after.dimensions.reading.nextReviewAt >= minNext).toBe(true);
    expect(after.nextReviewAt >= minNext).toBe(true);
  });

  it('promotes to Active Vocabulary only after activeSpeaking >= 75 across >= 2 distinct dates & contexts', () => {
    let item = makeVocab();
    // Repeated same-day active speaking cannot promote to active vocab alone
    item = updateVocabDimension(item, 'activeSpeaking', 'easy', 'ctx1', '2026-12-01T01:00:00.000Z');
    item = updateVocabDimension(item, 'activeSpeaking', 'easy', 'ctx1', '2026-12-01T02:00:00.000Z');
    item = updateVocabDimension(item, 'activeSpeaking', 'easy', 'ctx1', '2026-12-01T03:00:00.000Z');
    expect(item.dimensions.activeSpeaking.score).toBeGreaterThanOrEqual(75);
    expect(item.isActiveVocab).toBe(false);

    // Next day in a different context -> promotes!
    item = updateVocabDimension(item, 'activeSpeaking', 'good', 'ctx2', '2026-12-03T01:00:00.000Z');
    expect(item.isActiveVocab).toBe(true);
  });

  it('throttles new daily expressions when review backlog grows', () => {
    expect(computeAllowedNewExpressionsToday(4, 5).allowed).toBe(4);
    expect(computeAllowedNewExpressionsToday(4, 18).allowed).toBe(2);
    expect(computeAllowedNewExpressionsToday(4, 28).allowed).toBe(0);
  });

  it('requires cross-date and cross-context verification to mark grammar weakness mastered', () => {
    const w: GrammarWeakness = {
      id: 'gw-1',
      patternJa: '～ちゃう',
      titleZh: '口語縮約',
      category: 'colloquial_ellipsis',
      explanationZh: '說明',
      naturalExampleJa: '忘れちゃった',
      naturalExampleReading: 'わすれちゃった',
      naturalExampleZh: '忘了',
      occurrenceCount: 2,
      status: 'active',
      verifiedDates: [],
      verifiedContexts: [],
      firstSeenAt: '2026-12-01T00:00:00.000Z',
      lastSeenAt: '2026-12-01T00:00:00.000Z',
    };

    const step1 = recordGrammarPracticeOutcome(w, true, 'restaurant', '2026-12-02T10:00:00.000Z');
    expect(step1.status).toBe('improving');

    // Same date, different context -> still improving
    const step2 = recordGrammarPracticeOutcome(step1, true, 'hotel', '2026-12-02T15:00:00.000Z');
    expect(step2.status).toBe('improving');

    // Different date + different context -> mastered!
    const step3 = recordGrammarPracticeOutcome(step2, true, 'podcast', '2026-12-04T10:00:00.000Z');
    expect(step3.status).toBe('mastered');
  });
});
