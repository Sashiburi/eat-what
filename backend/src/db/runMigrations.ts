import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import type { DatabaseHandle } from './client.js';

export function runMigrations(database: DatabaseHandle): void {
  const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  if (!fs.existsSync(migrationsFolder)) throw new Error(`Migration directory does not exist: ${migrationsFolder}`);
  migrate(database.db, { migrationsFolder });
}
