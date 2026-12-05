import { describe, expect, it } from 'vitest';
import {
  computeDailyModuleAllocation,
  evaluateZoneAdaptation,
  type ListeningPerformanceSample,
} from '@/lib/engine/adaptive';

describe('AdaptiveLearningEngine', () => {
  it('never upgrades Zone on a single 100% score (requires >= 3 independent sessions)', () => {
    const singlePerfect: ListeningPerformanceSample[] = [
      {
        id: '1',
        dateKey: '2026-12-01',
        topicId: 'travel_restaurant',
        zone: 'zone2',
        firstBlindSelfRating: 100,
        firstBlindAccuracy: 100,
        retellingScore: 100,
      },
    ];
    const rec = evaluateZoneAdaptation('zone2', singlePerfect);
    expect(rec.action).toBe('insufficient_evidence');
    expect(rec.recommendedZone).toBe('zone2');
  });

  it('never downgrades Zone on a single bad session', () => {
    const samples: ListeningPerformanceSample[] = [
      { id: '1', dateKey: '2026-12-05', topicId: 't1', zone: 'zone2', firstBlindSelfRating: 35, firstBlindAccuracy: 30, retellingScore: 30 },
      { id: '2', dateKey: '2026-12-04', topicId: 't2', zone: 'zone2', firstBlindSelfRating: 75, firstBlindAccuracy: 80, retellingScore: 75 },
      { id: '3', dateKey: '2026-12-03', topicId: 't3', zone: 'zone2', firstBlindSelfRating: 80, firstBlindAccuracy: 75, retellingScore: 80 },
    ];
    const rec = evaluateZoneAdaptation('zone2', samples);
    expect(rec.action).toBe('hold');
    expect(rec.recommendedZone).toBe('zone2');
  });

  it('recommends step_up only after 3+ independent sessions consistently above 90%', () => {
    const samples: ListeningPerformanceSample[] = [
      { id: '1', dateKey: '2026-12-05', topicId: 't1', zone: 'zone2', firstBlindSelfRating: 95, firstBlindAccuracy: 100, retellingScore: 90 },
      { id: '2', dateKey: '2026-12-04', topicId: 't2', zone: 'zone2', firstBlindSelfRating: 92, firstBlindAccuracy: 95, retellingScore: 95 },
      { id: '3', dateKey: '2026-12-03', topicId: 't3', zone: 'zone2', firstBlindSelfRating: 95, firstBlindAccuracy: 95, retellingScore: 92 },
    ];
    const rec = evaluateZoneAdaptation('zone2', samples);
    expect(rec.action).toBe('step_up');
    expect(rec.recommendedZone).toBe('zone3');
  });

  it('recommends step_down after 3+ independent sessions consistently below 50%', () => {
    const samples: ListeningPerformanceSample[] = [
      { id: '1', dateKey: '2026-12-05', topicId: 't1', zone: 'zone2', firstBlindSelfRating: 40, firstBlindAccuracy: 35, retellingScore: 40 },
      { id: '2', dateKey: '2026-12-04', topicId: 't2', zone: 'zone2', firstBlindSelfRating: 45, firstBlindAccuracy: 40, retellingScore: 40 },
      { id: '3', dateKey: '2026-12-03', topicId: 't3', zone: 'zone2', firstBlindSelfRating: 35, firstBlindAccuracy: 45, retellingScore: 45 },
    ];
    const rec = evaluateZoneAdaptation('zone2', samples);
    expect(rec.action).toBe('step_down');
    expect(rec.recommendedZone).toBe('zone1');
  });

  it('computes 20/30/40 minute daily allocations preserving listening and speaking', () => {
    for (const mins of [20, 30, 40] as const) {
      const alloc = computeDailyModuleAllocation(mins, {
        recentBlindListeningAvg: 48,
        recentSpeakingCompletionRate: 0.5,
        dueReviewCount: 15,
      });
      expect(alloc.listening + alloc.vocabulary + alloc.shadowing + alloc.speaking + alloc.review).toBe(mins);
      expect(alloc.listening).toBeGreaterThanOrEqual(6);
      expect(alloc.speaking).toBeGreaterThanOrEqual(6);
    }
  });
});
