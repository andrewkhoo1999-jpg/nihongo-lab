import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  generateStructuredJson,
  resetModelCooldownsForTesting,
  stripNullValues,
} from '@/lib/ai/providers/llm';
import { resetDbForTesting } from '@/lib/db';
import {
  clearLearningHistory,
  exportFullBackup,
  getLessonById,
  getOrCreateProfile,
  getTodayStudySummary,
  importFullBackup,
  listListeningAttempts,
  listVocabItems,
  recordStudySession,
  saveListeningAttempt,
  updateLessonProgress,
  updateProfile,
  upsertVocabItem,
} from '@/lib/db/repositories';
import {
  DuplicateLessonBlockedError,
  generateOrLoadDailyLesson,
} from '@/lib/services/lesson-generator';
import { CURATED_BUNDLES } from '@/lib/curriculum/seed-lessons';
import { generateConversationTurn } from '@/lib/services/conversation-engine';
import { buildLearnerContextSummary } from '@/lib/services/learner-context';
import { getProviderConfig, getPublicCapabilities } from '@/lib/ai/config';
import { getBudgetStatus, logApiUsage } from '@/lib/ai/budget';
import { scoreDiagnostic } from '@/lib/services/assessment-service';
import { parseFirebaseCredentials, resetCloudSyncStateForTesting } from '@/lib/db/firestore-sync';
import {
  InstantPromptSchema,
  ListeningMaterialSchema,
  SpeakingFeedbackSchema,
  SpeakingScenarioSchema,
} from '@/lib/types';
import { computePinToken } from '@/lib/auth/pin';

describe('End-to-End Persistence, Security, Backup & Unconfigured Fallback', () => {
  beforeEach(() => {
    resetModelCooldownsForTesting();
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

  it('stacks multiple lessons on the same day (e.g. 40 min + extra 20 min) without overwriting', async () => {
    const first = await generateOrLoadDailyLesson({ durationMinutes: 40, zone: 'zone2' });
    updateLessonProgress(first.lesson.id, {
      status: 'completed',
      completedModules: ['listening', 'vocabulary', 'shadowing', 'speaking', 'review'],
      elapsedSeconds: 2400,
    });
    recordStudySession({
      moduleType: 'listening',
      lessonId: first.lesson.id,
      zone: 'zone2',
      durationSeconds: 2400,
    });

    // Same day, user has extra time and starts a 20-minute session
    const second = await generateOrLoadDailyLesson({ durationMinutes: 20, zone: 'zone2' });
    expect(second.fromCache).toBe(false);
    expect(second.lesson.id).not.toBe(first.lesson.id);
    expect(second.lesson.themeId).not.toBe(first.lesson.themeId);

    updateLessonProgress(second.lesson.id, {
      status: 'completed',
      completedModules: ['listening', 'vocabulary', 'shadowing', 'speaking', 'review'],
      elapsedSeconds: 1200,
    });
    recordStudySession({
      moduleType: 'speaking',
      lessonId: second.lesson.id,
      zone: 'zone2',
      durationSeconds: 1200,
    });

    const summary = getTodayStudySummary();
    expect(summary.totalLessonsToday).toBe(2);
    expect(summary.completedLessonsToday).toBe(2);
    expect(summary.plannedMinutesToday).toBe(60);
    expect(summary.loggedMinutesToday).toBe(60);
  });

  it('defaults Gemini provider to gemini-4-hydrogen and parses Firebase credentials safely', () => {
    process.env.LLM_PROVIDER = 'gemini';
    delete process.env.LLM_MODEL;
    process.env.LLM_API_KEY = 'AIza-dummy-test';
    const cfg = getProviderConfig();
    expect(cfg.llm.model).toBe('gemini-4-hydrogen');

    resetCloudSyncStateForTesting();
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      project_id: 'nihongo-lab-demo',
      client_email: 'firebase-adminsdk@nihongo-lab-demo.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----\\n',
    });
    const creds = parseFirebaseCredentials();
    expect(creds?.projectId).toBe('nihongo-lab-demo');
    expect(creds?.privateKey).toContain('\nTEST\n');

    // Public capabilities must never leak Firebase private key
    const caps = getPublicCapabilities();
    expect(caps.storageMode).toBe('firebase_firestore');
    expect(caps.crossDeviceSyncEnabled).toBe(true);
    expect(JSON.stringify(caps)).not.toContain('BEGIN PRIVATE KEY');

    // Cleanup env vars
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    expect(computePinToken('1234')).toBe(computePinToken('1234'));
    expect(computePinToken('1234')).not.toBe(computePinToken('9999'));
  });

  it('automatically fails over to fallback Gemini model when primary model returns 503 high demand', async () => {
    process.env.LLM_PROVIDER = 'gemini';
    process.env.LLM_API_KEY = 'AIza-test-key';
    process.env.LLM_MODEL = 'gemini-4-hydrogen';
    process.env.LLM_FALLBACK_MODELS = 'gemini-3.8-flash';

    const calledUrls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('gemini-4-hydrogen')) {
        return new Response(
          JSON.stringify({ error: { code: 503, message: 'high demand', status: 'UNAVAILABLE' } }),
          { status: 503 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"reply":"こんにちは！"}' }] } }],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      const res = await generateStructuredJson({
        systemPrompt: 'test',
        userPrompt: 'test',
        schema: z.object({ reply: z.string() }),
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.model).toBe('gemini-3.8-flash');
        expect(res.data.reply).toBe('こんにちは！');
      }
      expect(calledUrls.some((u) => u.includes('gemini-4-hydrogen'))).toBe(true);
      expect(calledUrls.some((u) => u.includes('gemini-3.8-flash'))).toBe(true);

      // Next turn immediately skips the congested model (cooldown active!) -> 1 single fast call
      calledUrls.length = 0;
      const res2 = await generateStructuredJson({
        systemPrompt: 'test',
        userPrompt: 'test 2',
        schema: z.object({ reply: z.string() }),
        fastMode: true,
      });
      expect(res2.ok).toBe(true);
      expect(calledUrls).toHaveLength(1);
      expect(calledUrls[0]).toContain('gemini-3.8-flash');
    } finally {
      fetchSpy.mockRestore();
      delete process.env.LLM_FALLBACK_MODELS;
    }
  });

  it('recovers gracefully when live Gemini replies in plain natural Japanese, defaults STT to instant browser speech, and tolerates sparse feedback JSON', async () => {
    process.env.LLM_PROVIDER = 'gemini';
    process.env.LLM_API_KEY = 'AIza-test-key';
    process.env.LLM_MODEL = 'gemini-4-hydrogen';
    process.env.LLM_FALLBACK_MODELS = '';
    delete process.env.STT_PROVIDER;

    // Default STT must stay 'none' so client uses instant real-time browser speech recognition
    expect(getProviderConfig().stt.provider).toBe('none');
    expect(getProviderConfig().stt.configured).toBe(false);

    // Sparse & explicit-null feedback JSON from Gemini must pass cleanly without "Expected string, received null"
    const sparseFeedback = SpeakingFeedbackSchema.safeParse(
      stripNullValues({
        taskCompleted: true,
        taskCompletionNoteZh: '順利完成點餐',
        situationalFitZh: null,
        registerAssessmentZh: null,
        simplePatternOveruseZh: null,
        trueErrors: [
          { originalJa: '水をください', issueZh: 'ok', correctedJa: 'お水をお願いします', grammarPattern: null },
        ],
        unnaturalButValid: null,
        pronunciationNoticeZh: null,
      })
    );
    expect(sparseFeedback.success).toBe(true);
    if (sparseFeedback.success) {
      expect(sparseFeedback.data.trueErrors).toHaveLength(1);
      expect(sparseFeedback.data.unnaturalButValid).toEqual([]);
      expect(sparseFeedback.data.pronunciationNoticeZh).toContain('發音');
    }

    const { lesson } = await generateOrLoadDailyLesson({ durationMinutes: 20, zone: 'zone2' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'かしこまりました。お名前を教えていただけますか？' }] } }],
          usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 18 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      const turnRes = await generateConversationTurn({
        scenario: lesson.content.speakingScenario,
        zone: 'zone2',
        mode: 'natural',
        correctionMode: 'end_of_session',
        immersionMode: false,
        turns: [],
        userTextJa: 'チェックインをお願いします。',
      });
      expect(turnRes.ok).toBe(true);
      if (turnRes.ok) {
        expect(turnRes.aiTurn.textJa).toBe('かしこまりました。お名前を教えていただけますか？');
      }
    } finally {
      fetchSpy.mockRestore();
      delete process.env.LLM_FALLBACK_MODELS;
    }
  });

  it('automatically fails over across providers to Groq backup when ALL Gemini models return 503', async () => {
    process.env.LLM_PROVIDER = 'gemini';
    process.env.LLM_API_KEY = 'AIza-test-key';
    process.env.LLM_MODEL = 'gemini-4-hydrogen';
    process.env.BACKUP_LLM_API_KEY = 'gsk-test-backup-key';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({ error: { code: 503, message: 'high demand', status: 'UNAVAILABLE' } }),
          { status: 503 }
        );
      }
      // Groq OpenAI-compatible backup responds cleanly!
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"reply":"いらっしゃいませ！"}' } }],
          usage: { prompt_tokens: 30, completion_tokens: 12 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      const res = await generateStructuredJson({
        systemPrompt: 'test',
        userPrompt: 'test',
        schema: z.object({ reply: z.string() }),
        fastMode: true,
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.provider).toBe('backup_groq');
        expect(res.model).toBe('qwen/qwen3.8-27b');
        expect(res.data.reply).toBe('いらっしゃいませ！');
      }
    } finally {
      fetchSpy.mockRestore();
      delete process.env.BACKUP_LLM_API_KEY;
    }
  });

  it('coerces flexible Groq/Qwen lesson schemas, strips <think> tags, tunes reasoning_effort, and accepts alternate reply keys', async () => {
    // 1. Flexible ListeningMaterialSchema, SpeakingScenarioSchema & InstantPromptSchema coercion
    const parsedListening = ListeningMaterialSchema.safeParse({
      id: 'qwen-l1',
      titleJa: '駅の案内',
      titleZh: '車站指引',
      topicId: 'travel_transit',
      zone: 'zone2',
      segments: [
        {
          speaker: '駅員',
          voiceHint: 'male',
          textJa: '次の快速は3番線から発車します。',
          translationZh: '下一班快速從第 3 月台發車。',
        },
        {
          speaker: '客',
          voiceHint: 'female',
          textJa: 'ありがとうございます。',
          translationZh: '謝謝您。',
        },
      ],
      questions: [
        {
          type: 'main_idea',
          questionJa: '快速はどこから発車しますか？',
          questionZh: '請問快速列車從哪裡發車？',
          answerFormat: 'multiple_choice',
          options: ['1番線', '3番線', '5番線'],
          correctIndex: '1',
          expectedPointsZh: '3番線から発車する',
          explanationZh: '站務員提到 3番線。',
        },
      ],
      keyExpressions: [
        {
          expressionJa: '〜から発車します',
          readingHiragana: 'からはっしゃします',
          meaningZh: '從～發車',
          register: 'formal',
          exampleJa: '次の電車は2番線から発車します。',
          exampleZh: '下一班電車從 2 號月台發車。',
        },
      ],
    });
    expect(parsedListening.success).toBe(true);
    if (parsedListening.success) {
      expect(parsedListening.data.segments[0].voiceHint).toBe('male_calm');
      expect(parsedListening.data.segments[1].voiceHint).toBe('female_calm');
      expect(parsedListening.data.questions[0].type).toBe('gist');
      expect(parsedListening.data.questions[0].answerFormat).toBe('choice');
      expect(parsedListening.data.questions[0].correctIndex).toBe(1);
      expect(parsedListening.data.questions[0].expectedPointsZh).toEqual(['3番線から発車する']);
      expect(parsedListening.data.keyExpressions[0].register).toBe('keigo');
      expect(parsedListening.data.audioAttribution).toBeTruthy();
      expect(parsedListening.data.difficulty.speechRate).toBe(3);
    }

    const parsedScenario = SpeakingScenarioSchema.safeParse({
      id: 'qwen-s1',
      titleJa: '駅で乗り換えを聞く',
      topicId: 'travel_transit',
      zone: 'zone2',
      register: 'informal',
      openingLineJa: 'いらっしゃいませ、何かお探しですか？',
      targetTurns: '15',
    });
    expect(parsedScenario.success).toBe(true);
    if (parsedScenario.success) {
      expect(parsedScenario.data.register).toBe('casual');
      expect(parsedScenario.data.targetTurns).toBe(10);
    }

    const parsedInstant = InstantPromptSchema.safeParse({
      promptJa: '渋谷行きは何番線ですか？',
      sampleNaturalRepliesJa: '3番線から出ていますよ。',
    });
    expect(parsedInstant.success).toBe(true);
    if (parsedInstant.success) {
      expect(parsedInstant.data.sampleNaturalRepliesJa).toEqual(['3番線から出ていますよ。']);
    }

    // 2. Groq backup: sends reasoning_effort:'none' for Qwen, falls back to gpt-oss with reasoning_effort:'low' & higher max_tokens, strips <think>, accepts alternate `reply` key
    process.env.LLM_PROVIDER = 'gemini';
    process.env.LLM_API_KEY = 'AIza-test-key';
    process.env.LLM_MODEL = 'gemini-4-hydrogen';
    process.env.BACKUP_LLM_API_KEY = 'gsk-test-backup-key';

    const capturedBodies: Array<{ model: string; reasoning_effort?: string; max_tokens?: number }> = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({ error: { code: 503, message: 'high demand', status: 'UNAVAILABLE' } }),
          { status: 503 }
        );
      }
      const parsedBody = JSON.parse(String(init?.body || '{}')) as {
        model: string;
        reasoning_effort?: string;
        max_tokens?: number;
      };
      capturedBodies.push(parsedBody);

      if (parsedBody.model.includes('qwen')) {
        // Simulate first backup returning invalid JSON so fallback to gpt-oss is also exercised
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'not json' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // gpt-oss returns <think> block + alternate `reply` key instead of `replyJa`
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '<think>User asked about platform 3. Keep it natural.</think>{"reply":"3番線からすぐ出ますよ！","replyMeaningZh":"馬上從 3 號月台發車喔！"}',
              },
            },
          ],
          usage: { prompt_tokens: 40, completion_tokens: 28 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      const { lesson } = await generateOrLoadDailyLesson({ durationMinutes: 20, zone: 'zone2' });
      const turnRes = await generateConversationTurn({
        scenario: lesson.content.speakingScenario,
        zone: 'zone2',
        mode: 'natural',
        correctionMode: 'end_of_session',
        immersionMode: false,
        turns: [],
        userTextJa: 'すみません、渋谷行きは何番線ですか？',
      });

      expect(turnRes.ok).toBe(true);
      if (turnRes.ok) {
        expect(turnRes.aiTurn.textJa).toBe('3番線からすぐ出ますよ！');
      }

      const qwenReq = capturedBodies.find((b) => b.model.includes('qwen'));
      const gptOssReq = capturedBodies.find((b) => b.model.includes('gpt-oss'));
      expect(qwenReq?.reasoning_effort).toBe('none');
      expect(gptOssReq?.reasoning_effort).toBe('low');
      expect((gptOssReq?.max_tokens || 0)).toBeGreaterThanOrEqual(1800);
    } finally {
      fetchSpy.mockRestore();
      delete process.env.BACKUP_LLM_API_KEY;
    }
  });

  it('never repeats previously studied built-in lessons and blocks duplicate fallback when AI is configured but temporarily unavailable', async () => {
    // Study every built-in curated bundle offline first
    const seenListeningIds = new Set<string>();
    for (let i = 0; i < CURATED_BUNDLES.length; i++) {
      const { lesson } = await generateOrLoadDailyLesson({
        durationMinutes: 20,
        zone: 'zone2',
        forceNew: true,
      });
      expect(seenListeningIds.has(lesson.content.listening.id)).toBe(false);
      seenListeningIds.add(lesson.content.listening.id);
    }
    expect(seenListeningIds.size).toBe(CURATED_BUNDLES.length);

    // Now with LLM configured but temporarily returning 503, system MUST block serving a repeated old lesson!
    process.env.LLM_PROVIDER = 'gemini';
    process.env.LLM_API_KEY = 'AIza-test-key';
    process.env.LLM_MODEL = 'gemini-4-hydrogen';
    process.env.LLM_FALLBACK_MODELS = '';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({ error: { code: 503, message: 'high demand', status: 'UNAVAILABLE' } }),
        { status: 503 }
      );
    });

    try {
      await expect(
        generateOrLoadDailyLesson({
          durationMinutes: 20,
          zone: 'zone2',
          forceNew: true,
        })
      ).rejects.toBeInstanceOf(DuplicateLessonBlockedError);
    } finally {
      fetchSpy.mockRestore();
      delete process.env.LLM_FALLBACK_MODELS;
    }
  });

  it('recovers truncated JSON replies in live roleplay and fails over to Groq when Gemini returns broken JSON', async () => {
    const { lesson } = await generateOrLoadDailyLesson({ durationMinutes: 20, zone: 'zone2' });

    // Case 1: Truncated JSON without backup configured -> recovers replyJa cleanly with IPADIC furigana
    process.env.LLM_PROVIDER = 'gemini';
    process.env.LLM_API_KEY = 'AIza-test-key';
    process.env.LLM_MODEL = 'gemini-4-hydrogen';
    process.env.LLM_FALLBACK_MODELS = '';
    delete process.env.BACKUP_LLM_API_KEY;

    const spy1 = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: '{"replyJa":"はい、このフライトなら十分間に合いますよ！すぐ搭乗口へどうぞ。","translationZh":"是的' }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      const turnRes = await generateConversationTurn({
        scenario: lesson.content.speakingScenario,
        zone: 'zone2',
        mode: 'natural',
        correctionMode: 'end_of_session',
        immersionMode: false,
        turns: [],
        userTextJa: 'このフライトが間に合いますか？',
      });
      expect(turnRes.ok).toBe(true);
      if (turnRes.ok) {
        expect(turnRes.aiTurn.textJa).toBe('はい、このフライトなら十分間に合いますよ！すぐ搭乗口へどうぞ。');
        expect(turnRes.aiTurn.furiganaJa).toContain('まにあいますよ');
      }
    } finally {
      spy1.mockRestore();
      delete process.env.LLM_FALLBACK_MODELS;
    }

    // Case 2: Gemini returns non-JSON garbage while Groq backup IS configured -> fails over cleanly to Groq
    process.env.BACKUP_LLM_API_KEY = 'gsk-test-backup-key';
    process.env.LLM_FALLBACK_MODELS = '';
    const spy2 = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: '{broken json' }] } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"replyJa":"大丈夫ですよ、まだ間に合います！","translationZh":"沒問題，還來得及！"}' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      const res = await generateStructuredJson({
        systemPrompt: 'test',
        userPrompt: 'test',
        schema: z.object({ replyJa: z.string(), translationZh: z.string() }),
        fastMode: true,
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.provider).toBe('backup_groq');
        expect(res.data.replyJa).toBe('大丈夫ですよ、まだ間に合います！');
      }
    } finally {
      spy2.mockRestore();
      delete process.env.BACKUP_LLM_API_KEY;
      delete process.env.LLM_FALLBACK_MODELS;
    }
  });
});
