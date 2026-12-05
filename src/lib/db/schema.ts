import type { DatabaseSync } from 'node:sqlite';

export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS learner_profiles (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS diagnostic_attempts (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  current_step INTEGER NOT NULL DEFAULT 0,
  answers_json TEXT NOT NULL,
  results_json TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS daily_lessons (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  theme_id TEXT NOT NULL,
  zone TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress',
  current_module TEXT NOT NULL DEFAULT 'listening',
  completed_modules_json TEXT NOT NULL DEFAULT '[]',
  content_json TEXT NOT NULL,
  elapsed_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_daily_lessons_date ON daily_lessons(date_key);
CREATE INDEX IF NOT EXISTS idx_daily_lessons_status ON daily_lessons(status);

CREATE TABLE IF NOT EXISTS listening_attempts (
  id TEXT PRIMARY KEY,
  lesson_id TEXT,
  material_id TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  zone TEXT NOT NULL,
  source_type TEXT NOT NULL,
  first_blind_self_rating REAL NOT NULL,
  first_blind_accuracy REAL NOT NULL,
  relisten_self_rating REAL,
  post_transcript_self_rating REAL,
  post_transcript_accuracy REAL,
  retelling_transcript TEXT,
  retelling_score REAL,
  missed_segment_ids_json TEXT NOT NULL DEFAULT '[]',
  answers_json TEXT NOT NULL DEFAULT '[]',
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_listening_zone ON listening_attempts(zone, created_at);

CREATE TABLE IF NOT EXISTS speaking_sessions (
  id TEXT PRIMARY KEY,
  lesson_id TEXT,
  topic_id TEXT NOT NULL,
  zone TEXT NOT NULL,
  practice_type TEXT NOT NULL, -- roleplay | instant_response | retelling | free_speaking | shadowing
  mode TEXT NOT NULL,          -- guided | natural | challenge
  correction_mode TEXT NOT NULL,
  scenario_json TEXT,
  turns_json TEXT NOT NULL DEFAULT '[]',
  feedback_json TEXT,
  task_completed INTEGER,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'in_progress',
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_speaking_created ON speaking_sessions(created_at);

CREATE TABLE IF NOT EXISTS vocab_items (
  id TEXT PRIMARY KEY,
  expression_ja TEXT NOT NULL UNIQUE,
  reading_hiragana TEXT NOT NULL,
  meaning_zh TEXT NOT NULL,
  data_json TEXT NOT NULL,
  next_review_at TEXT NOT NULL,
  is_active_vocab INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vocab_next_review ON vocab_items(next_review_at);

CREATE TABLE IF NOT EXISTS grammar_weaknesses (
  id TEXT PRIMARY KEY,
  pattern_ja TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS immersion_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  media_type TEXT NOT NULL,
  zone TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS study_sessions (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  module_type TEXT NOT NULL,
  lesson_id TEXT,
  zone TEXT,
  duration_seconds INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_study_sessions_date ON study_sessions(date_key);

CREATE TABLE IF NOT EXISTS weekly_assessments (
  id TEXT PRIMARY KEY,
  week_key TEXT NOT NULL,
  zone TEXT NOT NULL,
  status TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS monthly_reports (
  id TEXT PRIMARY KEY,
  month_key TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_usage_logs (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  month_key TEXT NOT NULL,
  service TEXT NOT NULL, -- llm | tts | stt
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_units INTEGER NOT NULL DEFAULT 0,
  output_units INTEGER NOT NULL DEFAULT 0,
  cache_hit INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd REAL,
  cost_status TEXT NOT NULL, -- estimated | unknown | zero_local
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_usage_date ON api_usage_logs(date_key);
CREATE INDEX IF NOT EXISTS idx_api_usage_month ON api_usage_logs(month_key);
`;

export function initializeSchema(db: DatabaseSync): void {
  db.exec(SCHEMA_SQL);
}
