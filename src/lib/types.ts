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

export const DifficultyVectorSchema = z.object({
  speechRate: z.number().min(1).max(5),
  lexicalComplexity: z.number().min(1).max(5),
  grammarComplexity: z.number().min(1).max(5),
  ellipsisLevel: z.number().min(1).max(5),
  infoDensity: z.number().min(1).max(5),
  sentenceLength: z.number().min(1).max(5),
  speakerCount: z.number().int().min(1).max(6),
  contextDependence: z.number().min(1).max(5),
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

export const TranscriptSegmentSchema = z.object({
  id: z.string(),
  speaker: z.string(),
  textJa: z.string(),
  furiganaJa: z.string(),
  translationZh: z.string(),
  notesZh: z.string().optional(),
  startSec: z.number().optional(),
  endSec: z.number().optional(),
  voiceHint: z.enum(['female_calm', 'male_calm', 'female_bright', 'male_casual']).optional(),
});
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;

export const ListeningQuestionSchema = z.object({
  id: z.string(),
  type: z.enum(['gist', 'detail', 'reason', 'condition', 'intent']),
  questionJa: z.string(),
  questionZh: z.string(),
  answerFormat: z.enum(['choice', 'short_answer']),
  options: z.array(z.string()).optional(),
  correctIndex: z.number().int().optional(),
  expectedPointsZh: z.array(z.string()),
  explanationZh: z.string(),
});
export type ListeningQuestion = z.infer<typeof ListeningQuestionSchema>;

export const ExpressionSeedSchema = z.object({
  expressionJa: z.string(),
  readingHiragana: z.string(),
  meaningZh: z.string(),
  exampleJa: z.string(),
  exampleReading: z.string(),
  exampleZh: z.string(),
  contextNoteZh: z.string(),
  register: z.enum(['casual', 'polite', 'keigo', 'neutral']),
  grammarTag: z.string().optional(),
});
export type ExpressionSeed = z.infer<typeof ExpressionSeedSchema>;

export const ListeningMaterialSchema = z.object({
  id: z.string(),
  titleJa: z.string(),
  titleZh: z.string(),
  topicId: z.string(),
  zone: ZoneSchema,
  sourceType: z.enum(['ai_generated', 'curated_builtin', 'real_native_media']),
  audioAttribution: z.string(),
  situationZh: z.string(),
  situationJa: z.string(),
  difficulty: DifficultyVectorSchema,
  segments: z.array(TranscriptSegmentSchema).min(2),
  questions: z.array(ListeningQuestionSchema).min(2),
  retellingPromptJa: z.string(),
  retellingPromptZh: z.string(),
  keyExpressions: z.array(ExpressionSeedSchema),
  grammarNotes: z.array(
    z.object({
      patternJa: z.string(),
      titleZh: z.string(),
      explanationZh: z.string(),
      exampleJa: z.string(),
      exampleReading: z.string(),
      exampleZh: z.string(),
    })
  ),
});
export type ListeningMaterial = z.infer<typeof ListeningMaterialSchema>;

// ============================================================================
// Speaking Roleplay, Instant Response & Evaluation
// ============================================================================

export const SpeakingScenarioSchema = z.object({
  id: z.string(),
  topicId: z.string(),
  zone: ZoneSchema,
  titleJa: z.string(),
  titleZh: z.string(),
  aiRoleJa: z.string(),
  aiRoleZh: z.string(),
  userGoalZh: z.string(),
  userGoalJa: z.string(),
  register: z.enum(['casual', 'polite', 'keigo']),
  openingLineJa: z.string(),
  openingLineFurigana: z.string(),
  openingLineZh: z.string(),
  twistHintsZh: z.array(z.string()),
  guidedKeywordsJa: z.array(z.string()),
  targetTurns: z.number().int().min(4).max(10),
});
export type SpeakingScenario = z.infer<typeof SpeakingScenarioSchema>;

export const InstantPromptSchema = z.object({
  id: z.string(),
  promptJa: z.string(),
  promptFurigana: z.string(),
  intentZh: z.string(),
  sampleNaturalRepliesJa: z.array(z.string()),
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
