import { loadEnv } from '../config/env.js';
import 'dotenv/config';
import { createDatabase } from './client.js';

const env = loadEnv();
const { sqlite } = createDatabase(env);

try {
  console.log('No demo data was inserted. Create a family through the setup API.');
} finally {
  sqlite.close();
}
