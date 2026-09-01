import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { AppEnv } from '../config/env.js';
import * as schema from './schema.js';

export function createDatabase(env: Pick<AppEnv, 'DATABASE_PATH'>) {
  const databasePath = env.DATABASE_PATH === ':memory:' ? env.DATABASE_PATH : path.resolve(env.DATABASE_PATH);
  if (databasePath !== ':memory:') fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const sqlite = new Database(databasePath);
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('temp_store = MEMORY');
  return { sqlite, db: drizzle(sqlite, { schema }) };
}

export type DatabaseHandle = ReturnType<typeof createDatabase>;
