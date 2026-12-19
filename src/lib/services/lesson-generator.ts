import crypto from 'node:crypto';
import { z } from 'zod';
import {
  type DailyDuration,
  type DailyLessonContent,
  type Zone,
  InstantPromptSchema,
  ListeningMaterialSchema,
  SpeakingScenarioSchema,
  ZONE_METADATA,
} from '@/lib/types';
import {
  countDueVocab,
  findCachedDailyLesson,
  getOrCreateProfile,
  listAllLessonHistory,
  listGrammarWeaknesses,
  listListeningAttempts,
  listSpeakingSessions,
  listVocabItems,
  saveDailyLesson,
  todayDateKey,
  type DailyLessonRecord,
} from '@/lib/db/repositories';
import {
  computeBlindCompositeScore,
  computeDailyModuleAllocation,
  getTargetConversationTurns,
} from '@/lib/engine/adaptive';
import { CURRICULUM_TOPICS, findTopicById } from '@/lib/curriculum/topics';
import { selectFreshCuratedBundle } from '@/lib/curriculum/seed-lessons';
import { buildLearnerContextSummary } from './learner-context';
import { generateStructuredJson } from '@/lib/ai/providers/llm';
import { getProviderConfig } from '@/lib/ai/config';
import { enrichLessonReadings } from '@/lib/japanese/reading';

const AiLessonPayloadSchema = z.object({
  listening: ListeningMaterialSchema,
  instantPrompts: z.array(InstantPromptSchema).default([]),
  freeSpeakingPrompt: z
    .object({
      promptJa: z.string().default('今日のテーマについて30秒〜1分ほど自由に話してみてください。'),
      promptZh: z.string().default('請針對今天的主題用日文自由口說 30–60 秒。'),
      targetSecondsMin: z.coerce.number().catch(30),
      targetSecondsMax: z.coerce.number().catch(90),
    })
    .default({
      promptJa: '今日のテーマについて30秒〜1分ほど自由に話してみてください。',
      promptZh: '請針對今天的主題用日文自由口說 30–60 秒。',
      targetSecondsMin: 30,
      targetSecondsMax: 90,
    }),
  speakingScenario: SpeakingScenarioSchema,
});

export class DuplicateLessonBlockedError extends Error {
  public readonly duplicateBlocked = true;
  constructor(messageZh: string) {
    super(messageZh);
    this.name = 'DuplicateLessonBlockedError';
  }
}

export async function generateOrLoadDailyLesson(params: {
  durationMinutes?: DailyDuration;
  zone?: Zone;
  topicId?: string;
  forceNew?: boolean;
  allowRepeatFallback?: boolean;
}): Promise<{ lesson: DailyLessonRecord; fromCache: boolean; aiNoteZh: string }> {
  const profile = getOrCreateProfile();
  const duration = params.durationMinutes ?? profile.dailyMinutes;
  const zone = params.zone ?? profile.currentZone;
  const dateKey = todayDateKey();

  if (!params.forceNew && !params.topicId) {
    const cached = findCachedDailyLesson(dateKey, zone, duration);
    if (cached) {
      return {
        lesson: cached,
        fromCache: true,
        aiNoteZh: '已載入今日快取課程（避免重複呼叫 AI 產生費用）。',
      };
    }
  }

  // Gather adaptive signals from ALL real DB history (never just last 7!)
  const recentListening = listListeningAttempts(6);
  const recentSpeaking = listSpeakingSessions(6);
  const dueReviewCount = countDueVocab();
  const history = listAllLessonHistory();
  const avoidTopics = history.studiedTopicIds;
  const avoidListeningIds = history.studiedListeningIds;
  const studiedTopicSet = new Set(avoidTopics);

  const recentBlindListeningAvg =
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

  const completedSpeaking = recentSpeaking.filter((s) => s.taskCompleted !== null);
  const recentSpeakingCompletionRate =
    completedSpeaking.length > 0
      ? completedSpeaking.filter((s) => s.taskCompleted).length / completedSpeaking.length
      : null;

  const allocation = computeDailyModuleAllocation(duration, {
    recentBlindListeningAvg,
    recentSpeakingCompletionRate,
    dueReviewCount,
  });

  const targetTurns = getTargetConversationTurns(duration);
  const activeWeaknesses = listGrammarWeaknesses()
    .filter((w) => w.status !== 'mastered')
    .slice(0, 3);
  const targetVocab = listVocabItems()
    .filter((v) => !v.isActiveVocab)
    .slice(0, 4);

  // Pick a strictly UNSTUDIED topic first across ALL 35 topics before ever revisiting an old one!
  const pickOldestTopic = () => {
    const candidates = CURRICULUM_TOPICS.filter((t) => t.supportedZones.includes(zone));
    const pool = candidates.length > 0 ? candidates : CURRICULUM_TOPICS;
    return (
      [...pool].sort(
        (a, b) => avoidTopics.indexOf(b.id) - avoidTopics.indexOf(a.id)
      )[0] || CURRICULUM_TOPICS[2]
    );
  };

  const chosenTopic = params.topicId
    ? findTopicById(params.topicId)
    : CURRICULUM_TOPICS.find(
        (t) =>
          t.supportedZones.includes(zone) &&
          !studiedTopicSet.has(t.id) &&
          profile.preferredTopics.includes(t.id)
      ) ||
      CURRICULUM_TOPICS.find((t) => t.supportedZones.includes(zone) && !studiedTopicSet.has(t.id)) ||
      CURRICULUM_TOPICS.find((t) => !studiedTopicSet.has(t.id)) ||
      pickOldestTopic();

  const previousTitlesForTopic = history.lessons
    .filter((l) => l.themeId === chosenTopic.id && l.listeningTitleJa)
    .map((l) => l.listeningTitleJa)
    .slice(0, 8);
  const recentAllTitles = history.lessons
    .map((l) => l.listeningTitleJa)
    .filter(Boolean)
    .slice(0, 12);

  const fullCfg = getProviderConfig();
  const hasAnyLlm = fullCfg.llm.configured || fullCfg.backupLlm.configured;
  let content: DailyLessonContent | null = null;
  let aiNoteZh = '';

  if (hasAnyLlm) {
    const learnerSummary = buildLearnerContextSummary();
    const systemPrompt = [
      'You are an expert Japanese SLA curriculum designer for a single Traditional-Chinese-speaking Malaysian learner (TOEIC 810, passed JLPT N2 100/180, likes live-action Japanese dramas/YouTube/podcasts, dislikes anime).',
      'Design a cohesive single-theme Japanese immersion lesson matching the exact Natural Japanese Zone requested (do NOT teach beginner N5/N4 textbook Japanese).',
      'Include natural spoken contractions/ellipsis appropriate to the Zone, non-trivial comprehension questions (reason, condition, intent, detail — NOT easy keyword guessing), and a realistic roleplay scenario with a live twist.',
      'Japanese text fields must be 100% natural authentic Japanese with ZERO Chinese words or Chinese loanword translations (e.g. ALWAYS write リキュール not 利口酒, カクテル not 雞尾酒, チーズ not 起司, ヨーグルト not 優格, メニュー not 菜單, タクシー not 計程車).',
      'Explanations and translations must be in Traditional Chinese (繁體中文).',
      'Return strictly valid JSON matching the requested schema.',
    ].join('\n');

    const userPrompt = JSON.stringify({
      task: 'Generate a cohesive, 100% BRAND-NEW daily Japanese immersion lesson',
      topic: chosenTopic,
      zone: ZONE_METADATA[zone],
      durationMinutes: duration,
      targetConversationTurns: targetTurns,
      learnerContextSummary: learnerSummary,
      strictOriginalityRule:
        'Create a completely fresh situation, characters, dialogue, and speaking scenario. NEVER reuse or closely imitate any previously studied lesson titles listed below.',
      previouslyStudiedTitlesToAvoid:
        previousTitlesForTopic.length > 0 ? previousTitlesForTopic : recentAllTitles,
      sizeBudgetGuideline:
        'Keep JSON compact and complete: 5-6 natural dialogue segments, 2-3 comprehension questions, 4 key expressions, 2 grammar notes, 3 instant prompts.',
      requiredJsonShape: {
        listening: {
          id: 'string',
          titleJa: 'string',
          titleZh: 'string',
          topicId: chosenTopic.id,
          zone,
          sourceType: 'ai_generated',
          audioAttribution: 'AI 生成練習教材（語音為 AI/瀏覽器合成語音，非真人母語錄音）',
          situationZh: 'string',
          situationJa: 'string',
          difficulty: {
            speechRate: '1-5',
            lexicalComplexity: '1-5',
            grammarComplexity: '1-5',
            ellipsisLevel: '1-5',
            infoDensity: '1-5',
            sentenceLength: '1-5',
            speakerCount: '1-4',
            contextDependence: '1-5',
          },
          segments: [
            {
              id: 'seg-1',
              speaker: 'Japanese speaker name',
              textJa: 'Pure natural Japanese only',
              furiganaJa: 'Hiragana reading',
              translationZh: 'Traditional Chinese translation',
              notesZh: 'Optional nuance note',
              voiceHint: 'female_calm | male_calm | female_bright | male_casual',
            },
          ],
          questions: [
            {
              id: 'q-1',
              type: 'gist | detail | reason | condition | intent',
              questionJa: 'string',
              questionZh: 'string',
              answerFormat: 'choice | short_answer',
              options: ['4 options if choice'],
              correctIndex: 0,
              expectedPointsZh: ['key points'],
              explanationZh: 'Traditional Chinese explanation',
            },
          ],
          retellingPromptJa: 'string',
          retellingPromptZh: 'string',
          keyExpressions: [
            {
              expressionJa: 'natural chunk',
              readingHiragana: 'hiragana',
              meaningZh: 'Traditional Chinese',
              exampleJa: 'natural Japanese sentence',
              exampleReading: 'hiragana',
              exampleZh: 'Traditional Chinese',
              contextNoteZh: 'usage nuance',
              register: 'casual | polite | keigo | neutral',
              grammarTag: 'optional pattern',
            },
          ],
          grammarNotes: [
            {
              patternJa: 'string',
              titleZh: 'string',
              explanationZh: 'string',
              exampleJa: 'string',
              exampleReading: 'string',
              exampleZh: 'string',
            },
          ],
        },
        instantPrompts: [
          {
            id: 'ip-1',
            promptJa: 'Pure natural Japanese question',
            promptFurigana: 'hiragana',
            intentZh: 'what to answer naturally',
            sampleNaturalRepliesJa: ['natural reply 1'],
          },
        ],
        freeSpeakingPrompt: {
          promptJa: 'string',
          promptZh: 'string',
          targetSecondsMin: 40,
          targetSecondsMax: 90,
        },
        speakingScenario: {
          id: 'sc-1',
          topicId: chosenTopic.id,
          zone,
          titleJa: 'string',
          titleZh: 'string',
          aiRoleJa: 'string',
          aiRoleZh: 'string',
          userGoalZh: 'string',
          userGoalJa: 'string',
          register: chosenTopic.defaultRegister,
          openingLineJa: 'Pure Japanese opening line',
          openingLineFurigana: 'hiragana',
          openingLineZh: 'Traditional Chinese',
          twistHintsZh: ['realistic unexpected twist'],
          guidedKeywordsJa: ['3-4 helpful Japanese keywords'],
          targetTurns,
        },
      },
    });

    const aiRes = await generateStructuredJson({
      systemPrompt,
      userPrompt,
      schema: AiLessonPayloadSchema,
      temperature: 0.7,
      maxTokens: 4800,
    });

    if (aiRes.ok) {
      const rawContent: DailyLessonContent = {
        themeId: chosenTopic.id,
        themeTitleZh: chosenTopic.titleZh,
        themeTitleJa: chosenTopic.titleJa,
        zone,
        sourceType: 'ai_generated',
        generationNoteZh: `已依據您的最近紀錄與弱點，透過 ${aiRes.provider} (${aiRes.model}) 生成個人化 ${ZONE_METADATA[zone].code} 主題課程。`,
        allocation,
        listening: {
          ...aiRes.data.listening,
          sourceType: 'ai_generated',
          zone,
          topicId: chosenTopic.id,
        },
        instantPrompts: aiRes.data.instantPrompts,
        freeSpeakingPrompt: aiRes.data.freeSpeakingPrompt,
        speakingScenario: {
          ...aiRes.data.speakingScenario,
          zone,
          topicId: chosenTopic.id,
          targetTurns,
        },
        linkedWeaknessIds: activeWeaknesses.map((w) => w.id),
        linkedVocabIds: targetVocab.map((v) => v.id),
      };
      // Recompute 100% accurate IPADIC hiragana readings & sanitize any slipped Chinese loanwords
      content = await enrichLessonReadings(rawContent);
      aiNoteZh = content.generationNoteZh;
    } else {
      aiNoteZh = `${aiRes.messageZh} 已自動改用內建精選教材。`;
    }
  } else {
    aiNoteZh = '未設定 LLM_API_KEY，本次課程使用內建精選自然日語教材（已依您的程度與主題選擇）。';
  }

  if (!content) {
    const { bundle, isRepeat } = selectFreshCuratedBundle(
      zone,
      params.topicId,
      avoidTopics,
      avoidListeningIds
    );
    // When LLM IS configured and ALL built-in lessons have ALREADY been studied,
    // NEVER silently reopen a previously studied lesson — tell the user cleanly so they can retry in 10s!
    if (isRepeat && hasAnyLlm && !params.allowRepeatFallback) {
      throw new DuplicateLessonBlockedError(
        `${aiNoteZh.replace(/ 已自動改用內建精選教材。$/, '')} 由於內建精選教材您都已經上過了，系統已主動擋下舊課程避免重複；請稍等 10 秒再點一次「開啟全新主題課程」重新生成全新內容！`
      );
    }

    const bundleTopic = findTopicById(bundle.topicId);
    const topicFallbackNote =
      params.topicId && bundle.topicId !== params.topicId
        ? `（您選擇的主題「${chosenTopic.titleZh}」因 AI 暫時壅塞無法即時生成，已先為您切換至尚未上過的內建精選主題「${bundleTopic.titleZh}」。）`
        : '';
    content = {
      themeId: bundle.topicId,
      themeTitleZh: bundleTopic.titleZh,
      themeTitleJa: bundleTopic.titleJa,
      zone: bundle.zone,
      sourceType: 'curated_builtin',
      generationNoteZh: `${aiNoteZh}${topicFallbackNote}`,
      allocation,
      listening: bundle.listening,
      instantPrompts: bundle.instantPrompts,
      freeSpeakingPrompt: bundle.freeSpeakingPrompt,
      speakingScenario: {
        ...bundle.speakingScenario,
        targetTurns,
      },
      linkedWeaknessIds: activeWeaknesses.map((w) => w.id),
      linkedVocabIds: targetVocab.map((v) => v.id),
    };
  }

  const nowIso = new Date().toISOString();
  const record: DailyLessonRecord = {
    id: `lesson-${crypto.randomUUID()}`,
    dateKey,
    themeId: content.themeId,
    zone: content.zone,
    durationMinutes: duration,
    status: 'in_progress',
    currentModule: 'listening',
    completedModules: [],
    content,
    elapsedSeconds: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  saveDailyLesson(record);
  return { lesson: record, fromCache: false, aiNoteZh };
}
