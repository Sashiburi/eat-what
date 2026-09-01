import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import { loadEnv } from '../config/env.js';
import { createDatabase } from '../db/client.js';
import { businessDate } from '../lib/time.js';

const env = loadEnv();
const { sqlite } = createDatabase(env);
const backupDir = path.resolve(env.BACKUP_DIR);
fs.mkdirSync(backupDir, { recursive: true });
const target = path.join(backupDir, `eat-what-${businessDate()}.sqlite`);
const temporary = `${target}.tmp`;

try {
  sqlite.backup(temporary).then(() => {
    fs.renameSync(temporary, target);
    const backups = fs.readdirSync(backupDir).filter((file) => file.endsWith('.sqlite')).sort().reverse();
    for (const file of backups.slice(7)) fs.rmSync(path.join(backupDir, file));
    console.log(`Backup created: ${target}`);
  }).catch((error: unknown) => {
    console.error('Backup failed', error);
    process.exitCode = 1;
  }).finally(() => sqlite.close());
} catch (error) {
  sqlite.close();
  throw error;
}
