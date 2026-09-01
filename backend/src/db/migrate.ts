import 'dotenv/config';
import { loadEnv } from '../config/env.js';
import { createDatabase } from './client.js';
import { runMigrations } from './runMigrations.js';

const env = loadEnv();
const { sqlite, db } = createDatabase(env);

try {
  runMigrations({ sqlite, db });
  console.log('Database migrations applied');
} finally {
  sqlite.close();
}
