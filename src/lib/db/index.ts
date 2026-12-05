import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { DatabaseSync } from 'node:sqlite';
import { initializeSchema } from './schema';

const require = createRequire(import.meta.url);

function loadSqlite(): { DatabaseSync: new (location: string) => DatabaseSync } {
  return require('node:sqlite') as { DatabaseSync: new (location: string) => DatabaseSync };
}

let dbInstance: DatabaseSync | null = null;
let currentDbPath: string | null = null;

export function resolveDatabasePath(): string {
  const envPath = process.env.DATABASE_PATH;
  if (envPath === ':memory:') return ':memory:';
  if (envPath && envPath.trim().length > 0) {
    return path.resolve(process.cwd(), envPath);
  }
  return path.resolve(process.cwd(), 'data', 'nihongo-lab.sqlite');
}

export function getDb(): DatabaseSync {
  const targetPath = resolveDatabasePath();
  if (dbInstance && currentDbPath === targetPath) {
    return dbInstance;
  }

  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors on reload
    }
    dbInstance = null;
  }

  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const { DatabaseSync: SqliteDatabaseSync } = loadSqlite();
  const db = new SqliteDatabaseSync(targetPath);
  initializeSchema(db);
  dbInstance = db;
  currentDbPath = targetPath;
  return db;
}

export function resetDbForTesting(customPath = ':memory:'): DatabaseSync {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
    dbInstance = null;
  }
  process.env.DATABASE_PATH = customPath;
  currentDbPath = null;
  return getDb();
}
