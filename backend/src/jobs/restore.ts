import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import Database from 'better-sqlite3';
import { loadEnv } from '../config/env.js';

const sourceArg = process.argv[2];
if (!sourceArg) throw new Error('Usage: npm run restore -- <backup-file>');
const env = loadEnv();
const source = path.resolve(sourceArg);
if (!fs.existsSync(source)) throw new Error(`Backup file does not exist: ${source}`);
const backup = new Database(source, { readonly: true });
try {
  const integrity = backup.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
  if (integrity.integrity_check !== 'ok') throw new Error('Backup integrity check failed');
} finally {
  backup.close();
}

const target = path.resolve(env.DATABASE_PATH);
const temporary = `${target}.restore.tmp`;
fs.copyFileSync(source, temporary);
const restored = new Database(temporary, { readonly: true });
try {
  const integrity = restored.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
  if (integrity.integrity_check !== 'ok') throw new Error('Restored database integrity check failed');
} finally {
  restored.close();
}
fs.renameSync(temporary, target);
console.log(`Database restored from: ${source}`);
