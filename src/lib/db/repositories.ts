import crypto from 'node:crypto';
import { getDb } from './index';
import {
  type DailyDuration,
  type DailyLessonContent,
  type GrammarWeakness,
  type ImmersionItem,
  type LearnerProfile,
  type SpeakingFeedback,
  type SpeakingTurn,
  type VocabItem,
  type Zone,
  LearnerProfileSchema,
} from '@/lib/types';
import { createInitialDimensions } from '@/lib/engine/srs';

export const DEFAULT_PROFILE_ID = 'primary-learner';

export function todayDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(now: Date = new Date()): string {
  return todayDateKey(now).slice(0, 7);
}

export function createDefaultLearnerProfile(): LearnerProfile {
  const now = new Date().toISOString();
  return {
    id: DEFAULT_PROFILE_ID,
    displayName: '學習者',
    nativeLanguage: 'zh-TW',
    interfaceLanguage: 'zh-TW',
    immersionMode: false,
    dailyMinutes: 30,
    currentZone: 'zone2',
    reinforcementZone: 'zone1',
    challengeZone: 'zone3',
    dailyNewExpressionsLimit: 4,
    preferredTopics: ['travel_restaurant', 'daily_today', 'daily_drama', 'travel_hotel', 'advanced_podcast'],
    dislikedTopics: ['anime'],
    jlptReference: {
      passedN3: true,
      passedN2: true,
      n2Total: 100,
      n2LanguageKnowledge: 37,
      n2Reading: 30,
      n2Listening: 33,
      englishToeic: 810,
      note: 'JLPT 成績僅作初始參考，不直接替代即時聽力與主動口說診斷；口說基準須由實測建立。',
    },
    skillBaselines: {
      naturalListening: null,
      fastSpokenListening: null,
      longSentenceConditionals: null,
      colloquialIdioms: null,
      grammarGaps: null,
      vocabReadingVsAudio: null,
      instantSpokenResponse: null,
      freeNarration: null,
      roleplayCommunication: null,
    },
    diagnosticStatus: 'not_started',
    diagnosticProgressStep: 0,
    speakingDefaultMode: 'natural',
    correctionMode: 'end_of_session',
    keepRecordings: true,
    dailyBudgetUsd: Number(process.env.DEFAULT_DAILY_BUDGET_USD || '1.0') || 1.0,
    monthlyBudgetUsd: Number(process.env.DEFAULT_MONTHLY_BUDGET_USD || '15.0') || 15.0,
    themeMode: 'light',
    createdAt: now,
    updatedAt: now,
  };
}

// ============================================================================
// Learner Profile Repository
// ============================================================================

export function getOrCreateProfile(): LearnerProfile {
  const db = getDb();
  const row = db
    .prepare('SELECT data_json FROM learner_profiles WHERE id = ?')
    .get(DEFAULT_PROFILE_ID) as { data_json: string } | undefined;

  if (row) {
    return LearnerProfileSchema.parse(JSON.parse(row.data_json));
  }

  const created = createDefaultLearnerProfile();
  db.prepare(
    'INSERT INTO learner_profiles (id, data_json, updated_at) VALUES (?, ?, ?)'
  ).run(created.id, JSON.stringify(created), created.updatedAt);

  // Seed initial high-relevance grammar watch items tailored to learner's known blindspots
  seedInitialGrammarWatchlist();
  return created;
}

export function updateProfile(patch: Partial<LearnerProfile>): LearnerProfile {
  const current = getOrCreateProfile();
  const next: LearnerProfile = LearnerProfileSchema.parse({
    ...current,
    ...patch,
    id: DEFAULT_PROFILE_ID,
    updatedAt: new Date().toISOString(),
  });
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO learner_profiles (id, data_json, updated_at) VALUES (?, ?, ?)'
  ).run(next.id, JSON.stringify(next), next.updatedAt);
  return next;
}

function seedInitialGrammarWatchlist(): void {
  const db = getDb();
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM grammar_weaknesses').get() as { cnt: number };
  if (existing.cnt > 0) return;

  const now = new Date().toISOString();
  const seeds: GrammarWeakness[] = [
    {
      id: 'gw-ellipsis-chau',
      patternJa: '～ちゃう／～じゃう・～とく',
      titleZh: '自然口語縮約（～てしまう／～ておく）',
      category: 'colloquial_ellipsis',
      explanationZh: '母語者口語幾乎不說完整的「～てしまう」「～ておく」，常縮成「～ちゃう」「～とく」，快速連音時容易漏聽語意。',
      naturalExampleJa: 'あ、改札でICカード出しとくの忘れちゃった。',
      naturalExampleReading: 'あ、かいさつでアイシーカードだしとくのわすれちゃった。',
      naturalExampleZh: '啊，我忘了先把交通卡拿出來過剪票口了。',
      occurrenceCount: 1,
      status: 'active',
      verifiedDates: [],
      verifiedContexts: [],
      firstSeenAt: now,
      lastSeenAt: now,
    },
    {
      id: 'gw-conditionals',
      patternJa: '～たら／～ば／～なら／～と',
      titleZh: '長句中的條件關係即時辨別',
      category: 'conditional_causal',
      explanationZh: '在店員回應或行程變更說明中，條件子句常夾帶省略或緩衝語氣，需立刻抓住「條件成立後的結果」。',
      naturalExampleJa: 'もし18時までに戻れそうなら、荷物そのまま預けといてもらえますよ。',
      naturalExampleReading: 'もし18じまでにもどれそうなら、にもつそのままあずけといてもらえますよ。',
      naturalExampleZh: '如果您 18 點前應該能回來的話，行李可以直接繼續寄放在這裡喔。',
      occurrenceCount: 1,
      status: 'active',
      verifiedDates: [],
      verifiedContexts: [],
      firstSeenAt: now,
      lastSeenAt: now,
    },
    {
      id: 'gw-register-switch',
      patternJa: '丁寧語・謙譲語 ↔ 普通体',
      titleZh: '情境敬語與普通體自然切換',
      category: 'register_keigo',
      explanationZh: '面對店員、飯店人員適合禮貌體／適度敬語；面對熟識朋友則用普通體。避免同一段對話混用語體。',
      naturalExampleJa: 'すみません、こちらのお席に変えていただくことってできますか？',
      naturalExampleReading: 'すみません、こちらのおせきにかえていただくことってできますか？',
      naturalExampleZh: '不好意思，請問可以幫我換到這邊的座位嗎？',
      occurrenceCount: 1,
      status: 'active',
      verifiedDates: [],
      verifiedContexts: [],
      firstSeenAt: now,
      lastSeenAt: now,
    },
  ];

  const stmt = db.prepare(
    'INSERT OR IGNORE INTO grammar_weaknesses (id, pattern_ja, category, status, occurrence_count, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  for (const s of seeds) {
    stmt.run(s.id, s.patternJa, s.category, s.status, s.occurrenceCount, JSON.stringify(s), now);
  }
}

// ============================================================================
// Daily Lessons Repository (with caching, pause & resume)
// ============================================================================

export interface DailyLessonRecord {
  id: string;
  dateKey: string;
  themeId: string;
  zone: Zone;
  durationMinutes: DailyDuration;
  status: 'in_progress' | 'paused' | 'completed';
  currentModule: 'listening' | 'vocabulary' | 'shadowing' | 'speaking' | 'review';
  completedModules: string[];
  content: DailyLessonContent;
  elapsedSeconds: number;
  createdAt: string;
  updatedAt: string;
}

function rowToLesson(row: Record<string, unknown>): DailyLessonRecord {
  return {
    id: String(row.id),
    dateKey: String(row.date_key),
    themeId: String(row.theme_id),
    zone: row.zone as Zone,
    durationMinutes: Number(row.duration_minutes) as DailyDuration,
    status: row.status as DailyLessonRecord['status'],
    currentModule: row.current_module as DailyLessonRecord['currentModule'],
    completedModules: JSON.parse(String(row.completed_modules_json || '[]')),
    content: JSON.parse(String(row.content_json)),
    elapsedSeconds: Number(row.elapsed_seconds || 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function findCachedDailyLesson(
  dateKey: string,
  zone: Zone,
  durationMinutes: DailyDuration
): DailyLessonRecord | null {
  const db = getDb();
  // Only return an unfinished (in_progress / paused) lesson for today.
  // Once a lesson is completed, starting again generates a brand-new extra session that stacks!
  const row = db
    .prepare(
      `SELECT * FROM daily_lessons
       WHERE date_key = ? AND zone = ? AND duration_minutes = ? AND status IN ('in_progress', 'paused')
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(dateKey, zone, durationMinutes) as Record<string, unknown> | undefined;
  return row ? rowToLesson(row) : null;
}

export function getTodayStudySummary(dateKey: string = todayDateKey()): {
  dateKey: string;
  completedLessonsToday: number;
  totalLessonsToday: number;
  plannedMinutesToday: number;
  loggedMinutesToday: number;
  lessonsToday: Array<{
    id: string;
    themeTitleZh: string;
    themeTitleJa: string;
    durationMinutes: number;
    zone: Zone;
    status: string;
    completedModulesCount: number;
  }>;
} {
  const db = getDb();
  const lessonRows = db
    .prepare('SELECT * FROM daily_lessons WHERE date_key = ? ORDER BY created_at ASC')
    .all(dateKey) as Record<string, unknown>[];
  const lessons = lessonRows.map(rowToLesson);

  const studyRow = db
    .prepare('SELECT COALESCE(SUM(duration_seconds), 0) as secs FROM study_sessions WHERE date_key = ?')
    .get(dateKey) as { secs: number };

  return {
    dateKey,
    completedLessonsToday: lessons.filter((l) => l.status === 'completed').length,
    totalLessonsToday: lessons.length,
    plannedMinutesToday: lessons.reduce((sum, l) => sum + l.durationMinutes, 0),
    loggedMinutesToday: Number(((studyRow.secs || 0) / 60).toFixed(1)),
    lessonsToday: lessons.map((l) => ({
      id: l.id,
      themeTitleZh: l.content.themeTitleZh,
      themeTitleJa: l.content.themeTitleJa,
      durationMinutes: l.durationMinutes,
      zone: l.zone,
      status: l.status,
      completedModulesCount: l.completedModules.length,
    })),
  };
}

export function saveDailyLesson(record: DailyLessonRecord): DailyLessonRecord {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO daily_lessons
     (id, date_key, theme_id, zone, duration_minutes, status, current_module, completed_modules_json, content_json, elapsed_seconds, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    record.id,
    record.dateKey,
    record.themeId,
    record.zone,
    record.durationMinutes,
    record.status,
    record.currentModule,
    JSON.stringify(record.completedModules),
    JSON.stringify(record.content),
    record.elapsedSeconds,
    record.createdAt,
    record.updatedAt
  );
  return record;
}

export function getLessonById(id: string): DailyLessonRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM daily_lessons WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToLesson(row) : null;
}

export function getLatestUnfinishedLesson(): DailyLessonRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM daily_lessons WHERE status IN ('in_progress', 'paused') ORDER BY updated_at DESC LIMIT 1`
    )
    .get() as Record<string, unknown> | undefined;
  return row ? rowToLesson(row) : null;
}

export function listRecentLessons(limit = 14): DailyLessonRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM daily_lessons ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Record<string, unknown>[];
  return rows.map(rowToLesson);
}

export interface StudiedLessonHistoryEntry {
  id: string;
  dateKey: string;
  themeId: string;
  zone: Zone;
  status: DailyLessonRecord['status'];
  listeningId: string;
  listeningTitleJa: string;
  createdAt: string;
}

/**
 * Returns ALL historical lessons ever studied (newest first), plus any standalone
 * listening material/topic IDs, so newly generated lessons NEVER repeat past content.
 */
export function listAllLessonHistory(): {
  lessons: StudiedLessonHistoryEntry[];
  studiedTopicIds: string[];
  studiedListeningIds: string[];
} {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT id, date_key, theme_id, zone, status, content_json, created_at FROM daily_lessons ORDER BY created_at DESC'
    )
    .all() as Array<Record<string, unknown>>;

  const lessons: StudiedLessonHistoryEntry[] = rows.map((row) => {
    let listeningId = '';
    let listeningTitleJa = '';
    try {
      const parsed = JSON.parse(String(row.content_json || '{}')) as {
        listening?: { id?: string; titleJa?: string };
      };
      listeningId = parsed.listening?.id || '';
      listeningTitleJa = parsed.listening?.titleJa || '';
    } catch {
      // ignore malformed historical JSON
    }
    return {
      id: String(row.id),
      dateKey: String(row.date_key),
      themeId: String(row.theme_id),
      zone: row.zone as Zone,
      status: row.status as DailyLessonRecord['status'],
      listeningId,
      listeningTitleJa,
      createdAt: String(row.created_at),
    };
  });

  const attemptRows = db
    .prepare('SELECT material_id, topic_id FROM listening_attempts ORDER BY created_at DESC')
    .all() as Array<{ material_id?: string; topic_id?: string }>;

  const topicSet = new Set<string>();
  const listeningIdSet = new Set<string>();

  for (const l of lessons) {
    if (l.themeId) topicSet.add(l.themeId);
    if (l.listeningId) listeningIdSet.add(l.listeningId);
  }
  for (const a of attemptRows) {
    if (a.topic_id) topicSet.add(String(a.topic_id));
    if (a.material_id) listeningIdSet.add(String(a.material_id));
  }

  return {
    lessons,
    studiedTopicIds: Array.from(topicSet),
    studiedListeningIds: Array.from(listeningIdSet),
  };
}

export function updateLessonProgress(
  id: string,
  patch: {
    status?: DailyLessonRecord['status'];
    currentModule?: DailyLessonRecord['currentModule'];
    completedModules?: string[];
    elapsedSeconds?: number;
  }
): DailyLessonRecord | null {
  const existing = getLessonById(id);
  if (!existing) return null;
  const updated: DailyLessonRecord = {
    ...existing,
    status: patch.status ?? existing.status,
    currentModule: patch.currentModule ?? existing.currentModule,
    completedModules: patch.completedModules ?? existing.completedModules,
    elapsedSeconds: patch.elapsedSeconds ?? existing.elapsedSeconds,
    updatedAt: new Date().toISOString(),
  };
  return saveDailyLesson(updated);
}

// ============================================================================
// Listening Attempts Repository (Strict separation: first-blind / relisten / post-transcript)
// ============================================================================

export interface ListeningAttemptRecord {
  id: string;
  lessonId: string | null;
  materialId: string;
  topicId: string;
  zone: Zone;
  sourceType: string;
  firstBlindSelfRating: number;
  firstBlindAccuracy: number;
  relistenSelfRating: number | null;
  postTranscriptSelfRating: number | null;
  postTranscriptAccuracy: number | null;
  retellingTranscript: string | null;
  retellingScore: number | null;
  missedSegmentIds: string[];
  answers: Array<{ questionId: string; answer: string; correct: boolean }>;
  durationSeconds: number;
  createdAt: string;
}

export function saveListeningAttempt(
  input: Omit<ListeningAttemptRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): ListeningAttemptRecord {
  const db = getDb();
  const record: ListeningAttemptRecord = {
    ...input,
    id: input.id || `la-${crypto.randomUUID()}`,
    createdAt: input.createdAt || new Date().toISOString(),
  };

  db.prepare(
    `INSERT OR REPLACE INTO listening_attempts
     (id, lesson_id, material_id, topic_id, zone, source_type, first_blind_self_rating, first_blind_accuracy,
      relisten_self_rating, post_transcript_self_rating, post_transcript_accuracy, retelling_transcript,
      retelling_score, missed_segment_ids_json, answers_json, duration_seconds, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    record.id,
    record.lessonId,
    record.materialId,
    record.topicId,
    record.zone,
    record.sourceType,
    record.firstBlindSelfRating,
    record.firstBlindAccuracy,
    record.relistenSelfRating,
    record.postTranscriptSelfRating,
    record.postTranscriptAccuracy,
    record.retellingTranscript,
    record.retellingScore,
    JSON.stringify(record.missedSegmentIds),
    JSON.stringify(record.answers),
    record.durationSeconds,
    record.createdAt
  );

  if (record.durationSeconds > 0) {
    recordStudySession({
      moduleType: 'listening',
      lessonId: record.lessonId,
      zone: record.zone,
      durationSeconds: record.durationSeconds,
      createdAt: record.createdAt,
    });
  }

  return record;
}

export function listListeningAttempts(limit = 50): ListeningAttemptRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM listening_attempts ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    lessonId: r.lesson_id ? String(r.lesson_id) : null,
    materialId: String(r.material_id),
    topicId: String(r.topic_id),
    zone: r.zone as Zone,
    sourceType: String(r.source_type),
    firstBlindSelfRating: Number(r.first_blind_self_rating),
    firstBlindAccuracy: Number(r.first_blind_accuracy),
    relistenSelfRating: r.relisten_self_rating !== null ? Number(r.relisten_self_rating) : null,
    postTranscriptSelfRating:
      r.post_transcript_self_rating !== null ? Number(r.post_transcript_self_rating) : null,
    postTranscriptAccuracy:
      r.post_transcript_accuracy !== null ? Number(r.post_transcript_accuracy) : null,
    retellingTranscript: r.retelling_transcript ? String(r.retelling_transcript) : null,
    retellingScore: r.retelling_score !== null ? Number(r.retelling_score) : null,
    missedSegmentIds: JSON.parse(String(r.missed_segment_ids_json || '[]')),
    answers: JSON.parse(String(r.answers_json || '[]')),
    durationSeconds: Number(r.duration_seconds || 0),
    createdAt: String(r.created_at),
  }));
}

// ============================================================================
// Speaking Sessions Repository
// ============================================================================

export interface SpeakingSessionRecord {
  id: string;
  lessonId: string | null;
  topicId: string;
  zone: Zone;
  practiceType: 'roleplay' | 'instant_response' | 'retelling' | 'free_speaking' | 'shadowing';
  mode: 'guided' | 'natural' | 'challenge';
  correctionMode: 'end_of_session' | 'immediate';
  scenario: Record<string, unknown> | null;
  turns: SpeakingTurn[];
  feedback: SpeakingFeedback | null;
  taskCompleted: boolean | null;
  durationSeconds: number;
  status: 'in_progress' | 'completed';
  createdAt: string;
  completedAt: string | null;
}

export function saveSpeakingSession(session: SpeakingSessionRecord): SpeakingSessionRecord {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO speaking_sessions
     (id, lesson_id, topic_id, zone, practice_type, mode, correction_mode, scenario_json, turns_json, feedback_json, task_completed, duration_seconds, status, created_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    session.id,
    session.lessonId,
    session.topicId,
    session.zone,
    session.practiceType,
    session.mode,
    session.correctionMode,
    session.scenario ? JSON.stringify(session.scenario) : null,
    JSON.stringify(session.turns),
    session.feedback ? JSON.stringify(session.feedback) : null,
    session.taskCompleted === null ? null : session.taskCompleted ? 1 : 0,
    session.durationSeconds,
    session.status,
    session.createdAt,
    session.completedAt
  );
  return session;
}

export function getSpeakingSession(id: string): SpeakingSessionRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM speaking_sessions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    lessonId: row.lesson_id ? String(row.lesson_id) : null,
    topicId: String(row.topic_id),
    zone: row.zone as Zone,
    practiceType: row.practice_type as SpeakingSessionRecord['practiceType'],
    mode: row.mode as SpeakingSessionRecord['mode'],
    correctionMode: row.correction_mode as SpeakingSessionRecord['correctionMode'],
    scenario: row.scenario_json ? JSON.parse(String(row.scenario_json)) : null,
    turns: JSON.parse(String(row.turns_json || '[]')),
    feedback: row.feedback_json ? JSON.parse(String(row.feedback_json)) : null,
    taskCompleted: row.task_completed === null ? null : Number(row.task_completed) === 1,
    durationSeconds: Number(row.duration_seconds || 0),
    status: row.status as SpeakingSessionRecord['status'],
    createdAt: String(row.created_at),
    completedAt: row.completed_at ? String(row.completed_at) : null,
  };
}

export function listSpeakingSessions(limit = 40): SpeakingSessionRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM speaking_sessions ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    lessonId: row.lesson_id ? String(row.lesson_id) : null,
    topicId: String(row.topic_id),
    zone: row.zone as Zone,
    practiceType: row.practice_type as SpeakingSessionRecord['practiceType'],
    mode: row.mode as SpeakingSessionRecord['mode'],
    correctionMode: row.correction_mode as SpeakingSessionRecord['correctionMode'],
    scenario: row.scenario_json ? JSON.parse(String(row.scenario_json)) : null,
    turns: JSON.parse(String(row.turns_json || '[]')),
    feedback: row.feedback_json ? JSON.parse(String(row.feedback_json)) : null,
    taskCompleted: row.task_completed === null ? null : Number(row.task_completed) === 1,
    durationSeconds: Number(row.duration_seconds || 0),
    status: row.status as SpeakingSessionRecord['status'],
    createdAt: String(row.created_at),
    completedAt: row.completed_at ? String(row.completed_at) : null,
  }));
}

// ============================================================================
// Vocabulary & Multi-dimensional SRS Repository
// ============================================================================

export function upsertVocabItem(input: {
  expressionJa: string;
  readingHiragana: string;
  meaningZh: string;
  exampleJa: string;
  exampleReading: string;
  exampleZh: string;
  contextNoteZh: string;
  register: VocabItem['register'];
  sourceType: VocabItem['sourceType'];
  sourceLabel: string;
}): { item: VocabItem; created: boolean } {
  const db = getDb();
  const existing = db
    .prepare('SELECT data_json FROM vocab_items WHERE expression_ja = ?')
    .get(input.expressionJa.trim()) as { data_json: string } | undefined;

  if (existing) {
    return { item: JSON.parse(existing.data_json) as VocabItem, created: false };
  }

  const now = new Date().toISOString();
  const item: VocabItem = {
    id: `v-${crypto.randomUUID()}`,
    expressionJa: input.expressionJa.trim(),
    readingHiragana: input.readingHiragana.trim(),
    meaningZh: input.meaningZh.trim(),
    exampleJa: input.exampleJa.trim(),
    exampleReading: input.exampleReading.trim(),
    exampleZh: input.exampleZh.trim(),
    contextNoteZh: input.contextNoteZh.trim(),
    register: input.register,
    sourceType: input.sourceType,
    sourceLabel: input.sourceLabel,
    firstLearnedAt: now,
    lastReviewedAt: null,
    nextReviewAt: now,
    dimensions: createInitialDimensions(now, input.sourceType === 'missed_sentence' ? 20 : 30),
    activeUseDates: [],
    activeUseContexts: [],
    isActiveVocab: false,
  };

  db.prepare(
    `INSERT INTO vocab_items
     (id, expression_ja, reading_hiragana, meaning_zh, data_json, next_review_at, is_active_vocab, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    item.id,
    item.expressionJa,
    item.readingHiragana,
    item.meaningZh,
    JSON.stringify(item),
    item.nextReviewAt,
    0,
    now,
    now
  );
  return { item, created: true };
}

export function saveVocabItem(item: VocabItem): VocabItem {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR REPLACE INTO vocab_items
     (id, expression_ja, reading_hiragana, meaning_zh, data_json, next_review_at, is_active_vocab, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    item.id,
    item.expressionJa,
    item.readingHiragana,
    item.meaningZh,
    JSON.stringify(item),
    item.nextReviewAt,
    item.isActiveVocab ? 1 : 0,
    item.firstLearnedAt,
    now
  );
  return item;
}

export function getVocabById(id: string): VocabItem | null {
  const db = getDb();
  const row = db.prepare('SELECT data_json FROM vocab_items WHERE id = ?').get(id) as
    | { data_json: string }
    | undefined;
  return row ? (JSON.parse(row.data_json) as VocabItem) : null;
}

export function listVocabItems(): VocabItem[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT data_json FROM vocab_items ORDER BY next_review_at ASC')
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as VocabItem);
}

export function countDueVocab(nowIso: string = new Date().toISOString()): number {
  const db = getDb();
  const row = db
    .prepare('SELECT COUNT(*) as cnt FROM vocab_items WHERE next_review_at <= ?')
    .get(nowIso) as { cnt: number };
  return row.cnt;
}

export function deleteVocabItem(id: string): void {
  const db = getDb();
  db.prepare('DELETE FROM vocab_items WHERE id = ?').run(id);
}

// ============================================================================
// Grammar Weaknesses Repository
// ============================================================================

export function listGrammarWeaknesses(): GrammarWeakness[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT data_json FROM grammar_weaknesses ORDER BY occurrence_count DESC, updated_at DESC')
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as GrammarWeakness);
}

export function upsertGrammarWeakness(
  input: Omit<GrammarWeakness, 'id' | 'occurrenceCount' | 'status' | 'verifiedDates' | 'verifiedContexts' | 'firstSeenAt' | 'lastSeenAt'>
): GrammarWeakness {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT data_json FROM grammar_weaknesses WHERE pattern_ja = ?')
    .get(input.patternJa.trim()) as { data_json: string } | undefined;

  if (existing) {
    const prev = JSON.parse(existing.data_json) as GrammarWeakness;
    const updated: GrammarWeakness = {
      ...prev,
      occurrenceCount: prev.occurrenceCount + 1,
      status: prev.status === 'mastered' ? 'active' : prev.status,
      lastSeenAt: now,
    };
    saveGrammarWeakness(updated);
    return updated;
  }

  const created: GrammarWeakness = {
    ...input,
    id: `gw-${crypto.randomUUID()}`,
    occurrenceCount: 1,
    status: 'active',
    verifiedDates: [],
    verifiedContexts: [],
    firstSeenAt: now,
    lastSeenAt: now,
  };
  saveGrammarWeakness(created);
  return created;
}

export function saveGrammarWeakness(item: GrammarWeakness): GrammarWeakness {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO grammar_weaknesses
     (id, pattern_ja, category, status, occurrence_count, data_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    item.id,
    item.patternJa,
    item.category,
    item.status,
    item.occurrenceCount,
    JSON.stringify(item),
    item.lastSeenAt
  );
  return item;
}

export function getGrammarWeaknessById(id: string): GrammarWeakness | null {
  const db = getDb();
  const row = db.prepare('SELECT data_json FROM grammar_weaknesses WHERE id = ?').get(id) as
    | { data_json: string }
    | undefined;
  return row ? (JSON.parse(row.data_json) as GrammarWeakness) : null;
}

// ============================================================================
// Immersion Library Repository
// ============================================================================

export function listImmersionItems(): ImmersionItem[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT data_json FROM immersion_items ORDER BY updated_at DESC')
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as ImmersionItem);
}

export function getImmersionItemById(id: string): ImmersionItem | null {
  const db = getDb();
  const row = db.prepare('SELECT data_json FROM immersion_items WHERE id = ?').get(id) as
    | { data_json: string }
    | undefined;
  return row ? (JSON.parse(row.data_json) as ImmersionItem) : null;
}

export function saveImmersionItem(item: ImmersionItem): ImmersionItem {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO immersion_items
     (id, title, media_type, zone, data_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    item.id,
    item.title,
    item.mediaType,
    item.zone,
    JSON.stringify(item),
    item.createdAt,
    item.updatedAt
  );
  return item;
}

export function deleteImmersionItem(id: string): void {
  const db = getDb();
  db.prepare('DELETE FROM immersion_items WHERE id = ?').run(id);
}

// ============================================================================
// Study Sessions, Diagnostic, Weekly Assessments & Monthly Reports
// ============================================================================

export function recordStudySession(input: {
  moduleType: string;
  lessonId?: string | null;
  zone?: string | null;
  durationSeconds: number;
  createdAt?: string;
}): void {
  const db = getDb();
  const createdAt = input.createdAt || new Date().toISOString();
  const dateKey = createdAt.slice(0, 10);
  db.prepare(
    `INSERT INTO study_sessions (id, date_key, module_type, lesson_id, zone, duration_seconds, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `ss-${crypto.randomUUID()}`,
    dateKey,
    input.moduleType,
    input.lessonId ?? null,
    input.zone ?? null,
    Math.max(0, Math.round(input.durationSeconds)),
    createdAt
  );
}

export function listStudySessions(days = 60): Array<{
  id: string;
  dateKey: string;
  moduleType: string;
  lessonId: string | null;
  zone: string | null;
  durationSeconds: number;
  createdAt: string;
}> {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM study_sessions ORDER BY created_at DESC LIMIT ?')
    .all(days * 20) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    dateKey: String(r.date_key),
    moduleType: String(r.module_type),
    lessonId: r.lesson_id ? String(r.lesson_id) : null,
    zone: r.zone ? String(r.zone) : null,
    durationSeconds: Number(r.duration_seconds),
    createdAt: String(r.created_at),
  }));
}

export function saveDiagnosticAttempt(attempt: {
  id: string;
  status: string;
  currentStep: number;
  answers: Record<string, unknown>;
  results: Record<string, unknown> | null;
  startedAt: string;
  completedAt: string | null;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO diagnostic_attempts
     (id, status, current_step, answers_json, results_json, started_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    attempt.id,
    attempt.status,
    attempt.currentStep,
    JSON.stringify(attempt.answers),
    attempt.results ? JSON.stringify(attempt.results) : null,
    attempt.startedAt,
    attempt.completedAt
  );
}

export function getLatestDiagnosticAttempt(): {
  id: string;
  status: string;
  currentStep: number;
  answers: Record<string, unknown>;
  results: Record<string, unknown> | null;
  startedAt: string;
  completedAt: string | null;
} | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM diagnostic_attempts ORDER BY started_at DESC LIMIT 1')
    .get() as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    status: String(row.status),
    currentStep: Number(row.current_step),
    answers: JSON.parse(String(row.answers_json || '{}')),
    results: row.results_json ? JSON.parse(String(row.results_json)) : null,
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : null,
  };
}

export function saveWeeklyAssessment(record: {
  id: string;
  weekKey: string;
  zone: Zone;
  status: 'in_progress' | 'completed';
  data: Record<string, unknown>;
  createdAt: string;
  completedAt: string | null;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO weekly_assessments (id, week_key, zone, status, data_json, created_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    record.id,
    record.weekKey,
    record.zone,
    record.status,
    JSON.stringify(record.data),
    record.createdAt,
    record.completedAt
  );
}

export function listWeeklyAssessments(limit = 12): Array<{
  id: string;
  weekKey: string;
  zone: Zone;
  status: string;
  data: Record<string, unknown>;
  createdAt: string;
  completedAt: string | null;
}> {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM weekly_assessments ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    weekKey: String(r.week_key),
    zone: r.zone as Zone,
    status: String(r.status),
    data: JSON.parse(String(r.data_json || '{}')),
    createdAt: String(r.created_at),
    completedAt: r.completed_at ? String(r.completed_at) : null,
  }));
}

// ============================================================================
// Backup Export / Import & Clear All Learning History
// ============================================================================

export function exportFullBackup(): Record<string, unknown> {
  const db = getDb();
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'nihongo-lab',
    storageType: 'local_sqlite',
    profile: getOrCreateProfile(),
    diagnosticAttempts: db.prepare('SELECT * FROM diagnostic_attempts').all(),
    dailyLessons: db.prepare('SELECT * FROM daily_lessons').all(),
    listeningAttempts: db.prepare('SELECT * FROM listening_attempts').all(),
    speakingSessions: db.prepare('SELECT * FROM speaking_sessions').all(),
    vocabItems: db.prepare('SELECT * FROM vocab_items').all(),
    grammarWeaknesses: db.prepare('SELECT * FROM grammar_weaknesses').all(),
    immersionItems: db.prepare('SELECT * FROM immersion_items').all(),
    studySessions: db.prepare('SELECT * FROM study_sessions').all(),
    weeklyAssessments: db.prepare('SELECT * FROM weekly_assessments').all(),
    monthlyReports: db.prepare('SELECT * FROM monthly_reports').all(),
    apiUsageLogs: db.prepare('SELECT * FROM api_usage_logs').all(),
  };
}

export function importFullBackup(payload: Record<string, unknown>): {
  restoredTables: Record<string, number>;
} {
  if (payload.app !== 'nihongo-lab' || payload.schemaVersion !== 1) {
    throw new Error('無效的備份檔案格式（需為日本語 Lab schemaVersion 1）。');
  }

  const profile = LearnerProfileSchema.parse(payload.profile);
  const db = getDb();

  db.exec('BEGIN IMMEDIATE');
  try {
    const tables = [
      'learner_profiles',
      'diagnostic_attempts',
      'daily_lessons',
      'listening_attempts',
      'speaking_sessions',
      'vocab_items',
      'grammar_weaknesses',
      'immersion_items',
      'study_sessions',
      'weekly_assessments',
      'monthly_reports',
      'api_usage_logs',
    ];
    for (const t of tables) {
      db.exec(`DELETE FROM ${t}`);
    }

    db.prepare('INSERT INTO learner_profiles (id, data_json, updated_at) VALUES (?, ?, ?)').run(
      profile.id,
      JSON.stringify(profile),
      profile.updatedAt
    );

    const restoredTables: Record<string, number> = { learner_profiles: 1 };

    const insertRows = (
      table: string,
      cols: string[],
      rows: unknown
    ) => {
      if (!Array.isArray(rows) || rows.length === 0) {
        restoredTables[table] = 0;
        return;
      }
      const placeholders = cols.map(() => '?').join(', ');
      const stmt = db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`);
      let count = 0;
      for (const r of rows) {
        const rec = r as Record<string, unknown>;
        stmt.run(...cols.map((c) => (rec[c] === undefined ? null : (rec[c] as string | number | null))));
        count += 1;
      }
      restoredTables[table] = count;
    };

    insertRows(
      'diagnostic_attempts',
      ['id', 'status', 'current_step', 'answers_json', 'results_json', 'started_at', 'completed_at'],
      payload.diagnosticAttempts
    );
    insertRows(
      'daily_lessons',
      [
        'id',
        'date_key',
        'theme_id',
        'zone',
        'duration_minutes',
        'status',
        'current_module',
        'completed_modules_json',
        'content_json',
        'elapsed_seconds',
        'created_at',
        'updated_at',
      ],
      payload.dailyLessons
    );
    insertRows(
      'listening_attempts',
      [
        'id',
        'lesson_id',
        'material_id',
        'topic_id',
        'zone',
        'source_type',
        'first_blind_self_rating',
        'first_blind_accuracy',
        'relisten_self_rating',
        'post_transcript_self_rating',
        'post_transcript_accuracy',
        'retelling_transcript',
        'retelling_score',
        'missed_segment_ids_json',
        'answers_json',
        'duration_seconds',
        'created_at',
      ],
      payload.listeningAttempts
    );
    insertRows(
      'speaking_sessions',
      [
        'id',
        'lesson_id',
        'topic_id',
        'zone',
        'practice_type',
        'mode',
        'correction_mode',
        'scenario_json',
        'turns_json',
        'feedback_json',
        'task_completed',
        'duration_seconds',
        'status',
        'created_at',
        'completed_at',
      ],
      payload.speakingSessions
    );
    insertRows(
      'vocab_items',
      [
        'id',
        'expression_ja',
        'reading_hiragana',
        'meaning_zh',
        'data_json',
        'next_review_at',
        'is_active_vocab',
        'created_at',
        'updated_at',
      ],
      payload.vocabItems
    );
    insertRows(
      'grammar_weaknesses',
      ['id', 'pattern_ja', 'category', 'status', 'occurrence_count', 'data_json', 'updated_at'],
      payload.grammarWeaknesses
    );
    insertRows(
      'immersion_items',
      ['id', 'title', 'media_type', 'zone', 'data_json', 'created_at', 'updated_at'],
      payload.immersionItems
    );
    insertRows(
      'study_sessions',
      ['id', 'date_key', 'module_type', 'lesson_id', 'zone', 'duration_seconds', 'created_at'],
      payload.studySessions
    );
    insertRows(
      'weekly_assessments',
      ['id', 'week_key', 'zone', 'status', 'data_json', 'created_at', 'completed_at'],
      payload.weeklyAssessments
    );
    insertRows(
      'monthly_reports',
      ['id', 'month_key', 'data_json', 'created_at'],
      payload.monthlyReports
    );
    insertRows(
      'api_usage_logs',
      [
        'id',
        'date_key',
        'month_key',
        'service',
        'provider',
        'model',
        'input_units',
        'output_units',
        'cache_hit',
        'estimated_cost_usd',
        'cost_status',
        'created_at',
      ],
      payload.apiUsageLogs
    );

    db.exec('COMMIT');
    return { restoredTables };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function clearLearningHistory(keepProfile = true): void {
  const db = getDb();
  const tables = [
    'diagnostic_attempts',
    'daily_lessons',
    'listening_attempts',
    'speaking_sessions',
    'vocab_items',
    'grammar_weaknesses',
    'immersion_items',
    'study_sessions',
    'weekly_assessments',
    'monthly_reports',
    'api_usage_logs',
  ];
  for (const t of tables) {
    db.exec(`DELETE FROM ${t}`);
  }
  if (!keepProfile) {
    db.exec('DELETE FROM learner_profiles');
  } else {
    updateProfile({
      diagnosticStatus: 'not_started',
      diagnosticProgressStep: 0,
      skillBaselines: createDefaultLearnerProfile().skillBaselines,
    });
  }
  seedInitialGrammarWatchlist();
}
