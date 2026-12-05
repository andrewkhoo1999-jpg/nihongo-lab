import type { GrammarWeakness } from '@/lib/types';

/**
 * Cross-date and cross-context verification for personal grammar weaknesses (Section 13 & 15).
 * A weakness can ONLY transition to 'mastered' after verified success on >= 2 distinct dates
 * AND in >= 2 distinct contexts.
 */
export function recordGrammarPracticeOutcome(
  weakness: GrammarWeakness,
  succeeded: boolean,
  contextTag: string,
  nowIso: string = new Date().toISOString()
): GrammarWeakness {
  const dateKey = nowIso.slice(0, 10);

  if (!succeeded) {
    return {
      ...weakness,
      occurrenceCount: weakness.occurrenceCount + 1,
      status: 'active',
      lastSeenAt: nowIso,
    };
  }

  const verifiedDates = weakness.verifiedDates.includes(dateKey)
    ? weakness.verifiedDates
    : [...weakness.verifiedDates, dateKey];
  const verifiedContexts = weakness.verifiedContexts.includes(contextTag)
    ? weakness.verifiedContexts
    : [...weakness.verifiedContexts, contextTag];

  const isMastered = verifiedDates.length >= 2 && verifiedContexts.length >= 2;

  return {
    ...weakness,
    verifiedDates,
    verifiedContexts,
    status: isMastered ? 'mastered' : 'improving',
    lastSeenAt: nowIso,
  };
}
