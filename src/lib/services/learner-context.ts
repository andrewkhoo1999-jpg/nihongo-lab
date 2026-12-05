import {
  getOrCreateProfile,
  listGrammarWeaknesses,
  listListeningAttempts,
  listRecentLessons,
  listSpeakingSessions,
  listVocabItems,
} from '@/lib/db/repositories';
import { computeBlindCompositeScore } from '@/lib/engine/adaptive';

/**
 * Produces a bounded, structured learner context summary for AI prompts (Section 15 & 20).
 * Keeps token overhead low while faithfully reflecting recent real performance and weaknesses.
 */
export function buildLearnerContextSummary(): Record<string, unknown> {
  const profile = getOrCreateProfile();
  const recentListening = listListeningAttempts(8);
  const recentSpeaking = listSpeakingSessions(6);
  const activeWeaknesses = listGrammarWeaknesses()
    .filter((w) => w.status !== 'mastered')
    .slice(0, 5);
  const allVocab = listVocabItems();
  const targetVocabForReuse = allVocab
    .filter((v) => !v.isActiveVocab)
    .sort((a, b) => a.dimensions.activeSpeaking.score - b.dimensions.activeSpeaking.score)
    .slice(0, 5);
  const recentThemes = listRecentLessons(7).map((l) => l.themeId);

  const blindAvg =
    recentListening.length > 0
      ? Math.round(
          recentListening.reduce(
            (sum, a) =>
              sum +
              computeBlindCompositeScore({
                id: a.id,
                dateKey: a.createdAt.slice(0, 10),
                topicId: a.topicId,
                zone: a.zone,
                firstBlindSelfRating: a.firstBlindSelfRating,
                firstBlindAccuracy: a.firstBlindAccuracy,
                retellingScore: a.retellingScore,
              }),
            0
          ) / recentListening.length
        )
      : null;

  const recentSpeakingErrors = recentSpeaking
    .flatMap((s) => s.feedback?.trueErrors.map((e) => e.issueZh) || [])
    .slice(0, 5);

  return {
    learnerBackground: {
      nativeLanguage: 'Traditional Chinese (Malaysian learner, English TOEIC 810)',
      jlptReference: 'Passed N2 (100/180: Lang 37, Reading 30, Listening 33) - reference only',
      coreWeaknesses: [
        'sound-to-meaning processing speed',
        'colloquial ellipsis & contractions',
        'real-time long sentence & conditional parsing',
        'natural idioms & high info density',
        'gap between passive reading and active speaking',
      ],
      mediaPreferences: 'Japanese live-action dramas, YouTube vlogs, podcasts (NO anime)',
    },
    currentZones: {
      primary: profile.currentZone,
      reinforcement: profile.reinforcementZone,
      challenge: profile.challengeZone,
    },
    dailyMinutes: profile.dailyMinutes,
    immersionMode: profile.immersionMode,
    recentPerformance: {
      recentBlindListeningCompositeAvg: blindAvg,
      listeningSampleCount: recentListening.length,
      speakingSessionCount: recentSpeaking.length,
      recentSpeakingErrors,
    },
    activeGrammarWeaknesses: activeWeaknesses.map((w) => ({
      patternJa: w.patternJa,
      titleZh: w.titleZh,
      occurrences: w.occurrenceCount,
    })),
    targetExpressionsToRecycle: targetVocabForReuse.map((v) => ({
      expressionJa: v.expressionJa,
      meaningZh: v.meaningZh,
      activeSpeakingScore: v.dimensions.activeSpeaking.score,
    })),
    recentThemesToAvoidRepeating: recentThemes,
  };
}
