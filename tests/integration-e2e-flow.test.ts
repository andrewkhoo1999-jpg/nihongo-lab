import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTesting } from '@/lib/db';
import {
  clearLearningHistory,
  exportFullBackup,
  getLessonById,
  getOrCreateProfile,
  importFullBackup,
  listListeningAttempts,
  listVocabItems,
  saveListeningAttempt,
  updateLessonProgress,
  updateProfile,
  upsertVocabItem,
} from '@/lib/db/repositories';
import { generateOrLoadDailyLesson } from '@/lib/services/lesson-generator';
import { generateConversationTurn } from '@/lib/services/conversation-engine';
import { buildLearnerContextSummary } from '@/lib/services/learner-context';
import { getPublicCapabilities } from '@/lib/ai/config';
import { getBudgetStatus, logApiUsage } from '@/lib/ai/budget';
import { scoreDiagnostic } from '@/lib/services/assessment-service';

describe('End-to-End Persistence, Security, Backup & Unconfigured Fallback', () => {
  beforeEach(() => {
    delete process.env.LLM_API_KEY;
    delete process.env.STT_API_KEY;
    delete process.env.TTS_API_KEY;
    process.env.LLM_PROVIDER = 'none';
    process.env.TTS_PROVIDER = 'none';
    process.env.STT_PROVIDER = 'none';
    resetDbForTesting(':memory:');
  });

  it('creates default learner profile aligned with N2 100/180 & Zone 2 start, and updates duration', () => {
    const profile = getOrCreateProfile();
    expect(profile.currentZone).toBe('zone2');
    expect(profile.dailyMinutes).toBe(30);
    expect(profile.jlptReference.n2Total).toBe(100);

    const updated = updateProfile({ dailyMinutes: 40 });
    expect(updated.dailyMinutes).toBe(40);
    expect(getOrCreateProfile().dailyMinutes).toBe(40);
  });

  it('scores initial diagnostic honestly without assuming N2 speaking ability', () => {
    const res = scoreDiagnostic({
      answers: {
        'diag-1-natural': { selectedIndex: 0, selfRatingPct: 70 },
        'diag-7-instant-response': { spokenTextJa: '大丈夫です', selfRatingPct: 40 },
      },
    });
    expect(res.recommendedPrimaryZone).toBe('zone2');
    expect(res.baselines.instantSpokenResponse).toBeLessThan(60);
  });

  it('generates, caches, pauses, and resumes cohesive daily lessons without API key', async () => {
    const first = await generateOrLoadDailyLesson({ durationMinutes: 30, zone: 'zone2' });
    expect(first.fromCache).toBe(false);
    expect(first.lesson.content.sourceType).toBe('curated_builtin');

    // Second call same day/zone/duration hits cache
    const second = await generateOrLoadDailyLesson({ durationMinutes: 30, zone: 'zone2' });
    expect(second.fromCache).toBe(true);
    expect(second.lesson.id).toBe(first.lesson.id);

    // Pause & resume
    updateLessonProgress(first.lesson.id, {
      status: 'paused',
      currentModule: 'speaking',
      completedModules: ['listening', 'vocabulary', 'shadowing'],
      elapsedSeconds: 840,
    });
    const reloaded = getLessonById(first.lesson.id);
    expect(reloaded?.status).toBe('paused');
    expect(reloaded?.currentModule).toBe('speaking');
    expect(reloaded?.completedModules).toContain('listening');
  });

  it('separates first-blind and post-transcript listening scores and feeds learner context', () => {
    const attempt = saveListeningAttempt({
      lessonId: null,
      materialId: 'curated-z2-restaurant',
      topicId: 'travel_restaurant',
      zone: 'zone2',
      sourceType: 'curated_builtin',
      firstBlindSelfRating: 55,
      firstBlindAccuracy: 67,
      relistenSelfRating: 75,
      postTranscriptSelfRating: 90,
      postTranscriptAccuracy: 100,
      retellingTranscript: 'カウンターに座って、アジの開きと出汁巻き卵を頼みました。',
      retellingScore: 80,
      missedSegmentIds: ['z2-r-3'],
      answers: [],
      durationSeconds: 420,
    });
    expect(attempt.firstBlindSelfRating).toBe(55);
    expect(attempt.postTranscriptSelfRating).toBe(90);

    const ctx = buildLearnerContextSummary();
    expect((ctx.recentPerformance as { listeningSampleCount: number }).listeningSampleCount).toBe(1);
  });

  it('honestly refuses live AI conversation when LLM_API_KEY is absent (never fakes AI replies)', async () => {
    const { lesson } = await generateOrLoadDailyLesson({ durationMinutes: 20, zone: 'zone2' });
    const res = await generateConversationTurn({
      scenario: lesson.content.speakingScenario,
      zone: 'zone2',
      mode: 'natural',
      correctionMode: 'end_of_session',
      immersionMode: false,
      turns: [],
      userTextJa: '予約してないんですが、一人大丈夫ですか？',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('unconfigured');
    }
  });

  it('never leaks API keys in public capabilities payload', () => {
    process.env.LLM_PROVIDER = 'openai';
    process.env.LLM_API_KEY = 'sk-super-secret-test-key-12345';
    const caps = getPublicCapabilities();
    expect(JSON.stringify(caps)).not.toContain('sk-super-secret-test-key-12345');
    expect(caps.llmConfigured).toBe(true);
  });

  it('enforces daily budget cap and stops new paid requests when exceeded', () => {
    updateProfile({ dailyBudgetUsd: 0.01, monthlyBudgetUsd: 5.0 });
    logApiUsage({
      service: 'llm',
      provider: 'openai',
      model: 'gpt-4o',
      inputUnits: 10_000,
      outputUnits: 2_000,
      cacheHit: false,
    });
    const status = getBudgetStatus();
    expect(status.exceeded).toBe(true);
    expect(status.warningMessageZh).toBeTruthy();
  });

  it('exports full JSON backup, clears data, and restores exact learning state', () => {
    upsertVocabItem({
      expressionJa: '埋まっちゃってて',
      readingHiragana: 'うまっちゃってて',
      meaningZh: '已經排滿了',
      exampleJa: '今ちょうどテーブルが埋まっちゃってて。',
      exampleReading: 'いまちょうどテーブルがうまっちゃってて。',
      exampleZh: '現在剛好桌席滿了。',
      contextNoteZh: '餐廳常見口語',
      register: 'polite',
      sourceType: 'daily_listening',
      sourceLabel: '餐廳點餐',
    });
    saveListeningAttempt({
      lessonId: null,
      materialId: 'm1',
      topicId: 'travel_restaurant',
      zone: 'zone2',
      sourceType: 'curated_builtin',
      firstBlindSelfRating: 65,
      firstBlindAccuracy: 70,
      relistenSelfRating: null,
      postTranscriptSelfRating: 90,
      postTranscriptAccuracy: 100,
      retellingTranscript: null,
      retellingScore: null,
      missedSegmentIds: [],
      answers: [],
      durationSeconds: 300,
    });

    const backup = exportFullBackup();
    clearLearningHistory(true);
    expect(listVocabItems()).toHaveLength(0);
    expect(listListeningAttempts()).toHaveLength(0);

    importFullBackup(backup);
    expect(listVocabItems()).toHaveLength(1);
    expect(listVocabItems()[0].expressionJa).toBe('埋まっちゃってて');
    expect(listListeningAttempts()).toHaveLength(1);
  });
});
