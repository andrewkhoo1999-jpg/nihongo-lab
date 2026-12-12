import { z } from 'zod';

// ============================================================================
// Core Natural Japanese Difficulty System (4 Zones + 8-Factor Vector)
// ============================================================================

export const ZoneSchema = z.enum(['zone1', 'zone2', 'zone3', 'zone4']);
export type Zone = z.infer<typeof ZoneSchema>;

export const ZONE_METADATA: Record<
  Zone,
  {
    id: Zone;
    code: string;
    nameEn: string;
    nameZh: string;
    nameJa: string;
    descriptionZh: string;
    descriptionJa: string;
    defaultSpeechRate: number;
  }
> = {
  zone1: {
    id: 'zone1',
    code: 'Zone 1',
    nameEn: 'Simple Native',
    nameZh: '清楚自然日語',
    nameJa: 'クリアな自然な日本語',
    descriptionZh: '生活、料理、購物、旅遊與簡單 Vlog；句子較短、資訊密度較低。',
    descriptionJa: '生活・料理・買い物・旅行などの分かりやすい自然な日本語。',
    defaultSpeechRate: 0.92,
  },
  zone2: {
    id: 'zone2',
    code: 'Zone 2',
    nameEn: 'Normal Native',
    nameZh: '一般母語日常',
    nameJa: '日常の自然な会話',
    descriptionZh: '日常聊天、普通日劇對話、街頭訪問、自然口語省略與生活 Podcast。',
    descriptionJa: 'ドラマの日常会話、街頭インタビュー、一般的なポッドキャスト。',
    defaultSpeechRate: 1.0,
  },
  zone3: {
    id: 'zone3',
    code: 'Zone 3',
    nameEn: 'Fast Native',
    nameZh: '快速母語對話',
    nameJa: '速めのネイティブ会話',
    descriptionZh: '語速較快、多人聊天、話題切換、大量省略與不完整句、較複雜日劇與 Podcast。',
    descriptionJa: '複数人の会話、話題転換、自然な省略が多いドラマ・ポッドキャスト。',
    defaultSpeechRate: 1.08,
  },
  zone4: {
    id: 'zone4',
    code: 'Zone 4',
    nameEn: 'High-density Native',
    nameZh: '高密度深度日語',
    nameJa: '高密度な議論・インタビュー',
    descriptionZh: '深度訪談、長篇觀點表達、抽象議題、複雜因果與條件關係。',
    descriptionJa: '深いインタビュー、抽象的な議論、複雑な因果・条件表現。',
    defaultSpeechRate: 1.12,
  },
};

export const DifficultyVectorSchema = z
  .object({
    speechRate: z.coerce.number().min(1).max(5).catch(3),
    lexicalComplexity: z.coerce.number().min(1).max(5).catch(3),
    grammarComplexity: z.coerce.number().min(1).max(5).catch(3),
    ellipsisLevel: z.coerce.number().min(1).max(5).catch(3),
    infoDensity: z.coerce.number().min(1).max(5).catch(3),
    sentenceLength: z.coerce.number().min(1).max(5).catch(3),
    speakerCount: z.coerce.number().int().min(1).max(6).catch(2),
    contextDependence: z.coerce.number().min(1).max(5).catch(3),
  })
  .default({
    speechRate: 3,
    lexicalComplexity: 3,
    grammarComplexity: 3,
    ellipsisLevel: 3,
    infoDensity: 3,
    sentenceLength: 3,
    speakerCount: 2,
    contextDependence: 3,
  });
export type DifficultyVector = z.infer<typeof DifficultyVectorSchema>;

// ============================================================================
// Learner Profile & Persistent Memory
// ============================================================================

export const DailyDurationSchema = z.union([z.literal(20), z.literal(30), z.literal(40)]);
export type DailyDuration = z.infer<typeof DailyDurationSchema>;

export const SpeakingModeSchema = z.enum(['guided', 'natural', 'challenge']);
export type SpeakingMode = z.infer<typeof SpeakingModeSchema>;

export const CorrectionModeSchema = z.enum(['end_of_session', 'immediate']);
export type CorrectionMode = z.infer<typeof CorrectionModeSchema>;

export const SkillBaselinesSchema = z.object({
  naturalListening: z.number().min(0).max(100).nullable(),
  fastSpokenListening: z.number().min(0).max(100).nullable(),
  longSentenceConditionals: z.number().min(0).max(100).nullable(),
  colloquialIdioms: z.number().min(0).max(100).nullable(),
  grammarGaps: z.number().min(0).max(100).nullable(),
  vocabReadingVsAudio: z.number().min(0).max(100).nullable(),
  instantSpokenResponse: z.number().min(0).max(100).nullable(),
  freeNarration: z.number().min(0).max(100).nullable(),
  roleplayCommunication: z.number().min(0).max(100).nullable(),
});
export type SkillBaselines = z.infer<typeof SkillBaselinesSchema>;

export const LearnerProfileSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  nativeLanguage: z.string(),
  interfaceLanguage: z.enum(['zh-TW', 'ja']),
  immersionMode: z.boolean(),
  dailyMinutes: DailyDurationSchema,
  currentZone: ZoneSchema,
  reinforcementZone: ZoneSchema,
  challengeZone: ZoneSchema,
  dailyNewExpressionsLimit: z.number().int().min(1).max(15),
  preferredTopics: z.array(z.string()),
  dislikedTopics: z.array(z.string()),
  jlptReference: z.object({
    passedN3: z.boolean(),
    passedN2: z.boolean(),
    n2Total: z.number(),
    n2LanguageKnowledge: z.number(),
    n2Reading: z.number(),
    n2Listening: z.number(),
    englishToeic: z.number(),
    note: z.string(),
  }),
  skillBaselines: SkillBaselinesSchema,
  diagnosticStatus: z.enum(['not_started', 'in_progress', 'completed', 'skipped']),
  diagnosticProgressStep: z.number().int().min(0),
  speakingDefaultMode: SpeakingModeSchema,
  correctionMode: CorrectionModeSchema,
  keepRecordings: z.boolean(),
  dailyBudgetUsd: z.number().min(0),
  monthlyBudgetUsd: z.number().min(0),
  themeMode: z.enum(['light', 'dark']),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LearnerProfile = z.infer<typeof LearnerProfileSchema>;

// ============================================================================
// Listening Material & 10-Step Blind Listening Structure
// ============================================================================

const FlexibleVoiceHintSchema = z
  .string()
  .optional()
  .transform((val): 'female_calm' | 'male_calm' | 'female_bright' | 'male_casual' | undefined => {
    if (!val) return undefined;
    const v = val.toLowerCase();
    if (v === 'female_calm' || v === 'male_calm' || v === 'female_bright' || v === 'male_casual') {
      return v;
    }
    if (v.includes('male') && !v.includes('female')) {
      return v.includes('casual') || v.includes('bright') ? 'male_casual' : 'male_calm';
    }
    if (v.includes('bright') || v.includes('casual')) return 'female_bright';
    return 'female_calm';
  });

const FlexibleRegisterSchema = z
  .string()
  .default('polite')
  .transform((val): 'casual' | 'polite' | 'keigo' | 'neutral' => {
    const v = val.toLowerCase();
    if (v === 'casual' || v === 'polite' || v === 'keigo' || v === 'neutral') return v;
    if (v.includes('casual') || v.includes('plain') || v.includes('informal') || v.includes('普通')) return 'casual';
    if (v.includes('keigo') || v.includes('formal') || v.includes('honorific') || v.includes('敬')) return 'keigo';
    if (v.includes('neutral')) return 'neutral';
    return 'polite';
  });

const FlexibleSpeakingRegisterSchema = z
  .string()
  .default('polite')
  .transform((val): 'casual' | 'polite' | 'keigo' => {
    const v = val.toLowerCase();
    if (v === 'casual' || v === 'polite' || v === 'keigo') return v;
    if (v.includes('casual') || v.includes('plain') || v.includes('informal') || v.includes('普通')) return 'casual';
    if (v.includes('keigo') || v.includes('formal') || v.includes('honorific') || v.includes('敬')) return 'keigo';
    return 'polite';
  });

export const TranscriptSegmentSchema = z.object({
  id: z.string().default('seg'),
  speaker: z.string().default('話者'),
  textJa: z.string().min(1),
  furiganaJa: z.string().default(''),
  translationZh: z.string().default(''),
  notesZh: z.string().optional(),
  startSec: z.coerce.number().optional(),
  endSec: z.coerce.number().optional(),
  voiceHint: FlexibleVoiceHintSchema,
});
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;

export const ListeningQuestionSchema = z.object({
  id: z.string().default('q'),
  type: z
    .string()
    .default('detail')
    .transform((val): 'gist' | 'detail' | 'reason' | 'condition' | 'intent' => {
      const v = val.toLowerCase();
      if (v === 'gist' || v === 'detail' || v === 'reason' || v === 'condition' || v === 'intent') return v;
      if (v.includes('main') || v.includes('summary') || v.includes('gist')) return 'gist';
      if (v.includes('why') || v.includes('cause') || v.includes('reason')) return 'reason';
      if (v.includes('cond') || v.includes('if')) return 'condition';
      if (v.includes('intent') || v.includes('nuance') || v.includes('infer')) return 'intent';
      return 'detail';
    }),
  questionJa: z.string().min(1),
  questionZh: z.string().default(''),
  answerFormat: z
    .string()
    .default('short_answer')
    .transform((val): 'choice' | 'short_answer' => {
      const v = val.toLowerCase();
      if (v === 'choice' || v.includes('choice') || v.includes('mcq')) return 'choice';
      return 'short_answer';
    }),
  options: z.array(z.string()).optional(),
  correctIndex: z.coerce.number().int().optional(),
  expectedPointsZh: z
    .union([z.array(z.string()), z.string().transform((s) => (s ? [s] : []))])
    .default([]),
  explanationZh: z.string().default(''),
});
export type ListeningQuestion = z.infer<typeof ListeningQuestionSchema>;

export const ExpressionSeedSchema = z.object({
  expressionJa: z.string().min(1),
  readingHiragana: z.string().default(''),
  meaningZh: z.string().default(''),
  exampleJa: z.string().default(''),
  exampleReading: z.string().default(''),
  exampleZh: z.string().default(''),
  contextNoteZh: z.string().default(''),
  register: FlexibleRegisterSchema,
  grammarTag: z.string().optional(),
});
export type ExpressionSeed = z.infer<typeof ExpressionSeedSchema>;

export const ListeningMaterialSchema = z.object({
  id: z.string().default('ai-listening'),
  titleJa: z.string().min(1),
  titleZh: z.string().default(''),
  topicId: z.string().default('general'),
  zone: ZoneSchema.catch('zone2'),
  sourceType: z.enum(['ai_generated', 'curated_builtin', 'real_native_media']).catch('ai_generated'),
  audioAttribution: z
    .string()
    .default('AI 生成練習教材（語音為 AI/瀏覽器合成語音，非真人母語錄音）'),
  situationZh: z.string().default(''),
  situationJa: z.string().default(''),
  difficulty: DifficultyVectorSchema,
  segments: z.array(TranscriptSegmentSchema).min(2),
  questions: z.array(ListeningQuestionSchema).min(1),
  retellingPromptJa: z.string().default('聞いた内容を自分の日本語で短くまとめてみてください。'),
  retellingPromptZh: z.string().default('請用自己的日文重述剛聽到的重點。'),
  keyExpressions: z.array(ExpressionSeedSchema).default([]),
  grammarNotes: z
    .array(
      z.object({
        patternJa: z.string().default(''),
        titleZh: z.string().default(''),
        explanationZh: z.string().default(''),
        exampleJa: z.string().default(''),
        exampleReading: z.string().default(''),
        exampleZh: z.string().default(''),
      })
    )
    .default([]),
});
export type ListeningMaterial = z.infer<typeof ListeningMaterialSchema>;

// ============================================================================
// Speaking Roleplay, Instant Response & Evaluation
// ============================================================================

export const SpeakingScenarioSchema = z.object({
  id: z.string().default('ai-scenario'),
  topicId: z.string().default('general'),
  zone: ZoneSchema.catch('zone2'),
  titleJa: z.string().min(1),
  titleZh: z.string().default(''),
  aiRoleJa: z.string().default('日本の会話相手'),
  aiRoleZh: z.string().default('日本對話對象'),
  userGoalZh: z.string().default('用自然日文完成本情境溝通。'),
  userGoalJa: z.string().default('自然な日本語でコミュニケーションを完了する。'),
  register: FlexibleSpeakingRegisterSchema,
  openingLineJa: z.string().min(1),
  openingLineFurigana: z.string().default(''),
  openingLineZh: z.string().default(''),
  twistHintsZh: z.array(z.string()).default([]),
  guidedKeywordsJa: z.array(z.string()).default([]),
  targetTurns: z.coerce
    .number()
    .int()
    .catch(6)
    .transform((n) => Math.min(10, Math.max(4, n))),
});
export type SpeakingScenario = z.infer<typeof SpeakingScenarioSchema>;

export const InstantPromptSchema = z.object({
  id: z.string().default('ip'),
  promptJa: z.string().min(1),
  promptFurigana: z.string().default(''),
  intentZh: z.string().default(''),
  sampleNaturalRepliesJa: z
    .union([z.array(z.string()), z.string().transform((s) => (s ? [s] : []))])
    .default([]),
});
export type InstantPrompt = z.infer<typeof InstantPromptSchema>;

export const SpeakingTurnSchema = z.object({
  id: z.string(),
  speaker: z.enum(['ai', 'user']),
  textJa: z.string(),
  furiganaJa: z.string().optional(),
  translationZh: z.string().optional(),
  timestamp: z.string(),
  responseLatencyMs: z.number().optional(),
  immediateNoteZh: z.string().optional(),
});
export type SpeakingTurn = z.infer<typeof SpeakingTurnSchema>;

export const SpeakingFeedbackSchema = z.object({
  taskCompleted: z.boolean().default(true),
  taskCompletionNoteZh: z.string().default('已完成本次情境溝通練習。'),
  situationalFitZh: z.string().default('回應方向符合情境脈絡。'),
  registerAssessmentZh: z.string().default('語體大致合宜，請持續留意對象與場合的敬語切換。'),
  simplePatternOveruseZh: z.string().default('可嘗試多融入自然口語連接詞與緩衝表達。'),
  trueErrors: z
    .array(
      z.object({
        originalJa: z.string().default(''),
        issueZh: z.string().default(''),
        correctedJa: z.string().default(''),
        grammarPattern: z.string().optional(),
      })
    )
    .default([]),
  unnaturalButValid: z
    .array(
      z.object({
        originalJa: z.string().default(''),
        naturalJa: z.string().default(''),
        reasonZh: z.string().default(''),
      })
    )
    .default([]),
  validPersonalExpressions: z
    .array(
      z.object({
        expressionJa: z.string().default(''),
        praiseZh: z.string().default(''),
      })
    )
    .default([]),
  recommendedAlternatives: z
    .array(
      z.object({
        expressionJa: z.string().default(''),
        readingHiragana: z.string().default(''),
        meaningZh: z.string().default(''),
        usageNoteZh: z.string().default(''),
      })
    )
    .default([]),
  sentencesToPractice: z
    .array(
      z.object({
        sentenceJa: z.string().default(''),
        readingHiragana: z.string().default(''),
        meaningZh: z.string().default(''),
      })
    )
    .default([]),
  detectedWeakGrammarPatterns: z.array(z.string()).default([]),
  pronunciationNoticeZh: z
    .string()
    .default('說明：本次回饋基於語音辨識文字與語意表現，不包含音高重音或發音評分（語音辨識成功不等於發音正確）。'),
});
export type SpeakingFeedback = z.infer<typeof SpeakingFeedbackSchema>;

// ============================================================================
// Daily Cohesive Lesson Structure
// ============================================================================

export const ModuleAllocationSchema = z.object({
  listening: z.number().int().min(3),
  vocabulary: z.number().int().min(1),
  shadowing: z.number().int().min(1),
  speaking: z.number().int().min(4),
  review: z.number().int().min(1),
  rationaleZh: z.string(),
});
export type ModuleAllocation = z.infer<typeof ModuleAllocationSchema>;

export const DailyLessonContentSchema = z.object({
  themeId: z.string(),
  themeTitleZh: z.string(),
  themeTitleJa: z.string(),
  zone: ZoneSchema,
  sourceType: z.enum(['ai_generated', 'curated_builtin']),
  generationNoteZh: z.string(),
  allocation: ModuleAllocationSchema,
  listening: ListeningMaterialSchema,
  instantPrompts: z.array(InstantPromptSchema),
  freeSpeakingPrompt: z.object({
    promptJa: z.string(),
    promptZh: z.string(),
    targetSecondsMin: z.number(),
    targetSecondsMax: z.number(),
  }),
  speakingScenario: SpeakingScenarioSchema,
  linkedWeaknessIds: z.array(z.string()),
  linkedVocabIds: z.array(z.string()),
});
export type DailyLessonContent = z.infer<typeof DailyLessonContentSchema>;

// ============================================================================
// 4-Dimensional Vocabulary / Expression SRS
// ============================================================================

export const VocabDimensionKeySchema = z.enum([
  'reading',
  'listening',
  'instantUnderstanding',
  'activeSpeaking',
]);
export type VocabDimensionKey = z.infer<typeof VocabDimensionKeySchema>;

export const DimensionProgressSchema = z.object({
  score: z.number().min(0).max(100),
  intervalDays: z.number().min(0),
  easeFactor: z.number().min(1.3).max(3.0),
  nextReviewAt: z.string(),
  successCount: z.number().int().min(0),
  failCount: z.number().int().min(0),
  lastReviewedAt: z.string().nullable(),
});
export type DimensionProgress = z.infer<typeof DimensionProgressSchema>;

export const VocabItemSchema = z.object({
  id: z.string(),
  expressionJa: z.string(),
  readingHiragana: z.string(),
  meaningZh: z.string(),
  exampleJa: z.string(),
  exampleReading: z.string(),
  exampleZh: z.string(),
  contextNoteZh: z.string(),
  register: z.enum(['casual', 'polite', 'keigo', 'neutral']),
  sourceType: z.enum([
    'daily_listening',
    'daily_speaking',
    'missed_sentence',
    'speaking_error',
    'immersion_media',
    'manual',
    'knowledge_gap',
  ]),
  sourceLabel: z.string(),
  firstLearnedAt: z.string(),
  lastReviewedAt: z.string().nullable(),
  nextReviewAt: z.string(),
  dimensions: z.object({
    reading: DimensionProgressSchema,
    listening: DimensionProgressSchema,
    instantUnderstanding: DimensionProgressSchema,
    activeSpeaking: DimensionProgressSchema,
  }),
  activeUseDates: z.array(z.string()),
  activeUseContexts: z.array(z.string()),
  isActiveVocab: z.boolean(),
});
export type VocabItem = z.infer<typeof VocabItemSchema>;

// ============================================================================
// Grammar Weakness Graph
// ============================================================================

export const GrammarWeaknessSchema = z.object({
  id: z.string(),
  patternJa: z.string(),
  titleZh: z.string(),
  category: z.enum([
    'conditional_causal',
    'colloquial_ellipsis',
    'register_keigo',
    'grammar_confusion',
    'pattern_overuse',
    'listening_gap',
    'speaking_error',
  ]),
  explanationZh: z.string(),
  naturalExampleJa: z.string(),
  naturalExampleReading: z.string(),
  naturalExampleZh: z.string(),
  occurrenceCount: z.number().int().min(1),
  status: z.enum(['active', 'improving', 'mastered']),
  verifiedDates: z.array(z.string()),
  verifiedContexts: z.array(z.string()),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
});
export type GrammarWeakness = z.infer<typeof GrammarWeaknessSchema>;

// ============================================================================
// Immersion Library (Real Native Media)
// ============================================================================

export const ImmersionMediaTypeSchema = z.enum([
  'drama',
  'youtube',
  'podcast',
  'transcript',
  'subtitle_file',
  'user_audio',
  'rss_podcast',
]);
export type ImmersionMediaType = z.infer<typeof ImmersionMediaTypeSchema>;

export const ImmersionItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  mediaType: ImmersionMediaTypeSchema,
  isRealNativeMedia: z.literal(true),
  sourceUrl: z.string().nullable(),
  audioUrl: z.string().nullable().optional(),
  zone: ZoneSchema,
  rawTranscript: z.string(),
  segments: z.array(TranscriptSegmentSchema),
  missedSegmentIds: z.array(z.string()),
  unassistedComprehensionPct: z.number().min(0).max(100).nullable(),
  notesZh: z.string(),
  generatedQuestions: z.array(ListeningQuestionSchema),
  generatedSpeakingPromptJa: z.string().nullable(),
  generatedSpeakingPromptZh: z.string().nullable(),
  progressPct: z.number().min(0).max(100),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ImmersionItem = z.infer<typeof ImmersionItemSchema>;
