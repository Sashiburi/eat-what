import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import type { DatabaseHandle } from './client.js';

function resolveMigrationsFolder(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // When built, tsc emits to dist/src/db and does not copy .sql files; fall back
  // to the source tree so `npm start` works from the project root.
  const candidates = [path.join(here, 'migrations'), path.resolve(process.cwd(), 'src/db/migrations')];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'meta', '_journal.json'))) return candidate;
  }
  throw new Error(`Migration directory does not exist (looked in: ${candidates.join(', ')})`);
}

export function runMigrations(database: DatabaseHandle): void {
  migrate(database.db, { migrationsFolder: resolveMigrationsFolder() });
}
