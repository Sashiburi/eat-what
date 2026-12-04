import fs from 'node:fs';
import 'dotenv/config';
import { loadEnv } from './config/env.js';
import { createDatabase } from './db/client.js';
import { createApp } from './app.js';
import { cleanupUnreferencedUploads } from './jobs/uploadCleanupJob.js';
import { runNotificationJobs } from './jobs/notificationJob.js';
import { runOrderLockScan } from './jobs/orderLockJob.js';
import { runMigrations } from './db/runMigrations.js';

const env = loadEnv();
fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });
fs.mkdirSync(env.BACKUP_DIR, { recursive: true });
const database = createDatabase(env);
runMigrations(database);
const app = createApp({ env, database });
try {
  runNotificationJobs(database);
  runOrderLockScan(database);
} catch (error) {
  console.error('Initial scheduled job failed', error);
}
const notificationTimer = setInterval(() => {
  try {
    runNotificationJobs(database);
  } catch (error) {
    console.error('Notification job failed', error);
  }
}, 60 * 1000);
notificationTimer.unref();
const orderLockTimer = setInterval(() => {
  try {
    runOrderLockScan(database);
  } catch (error) {
    console.error('Order lock scan failed', error);
  }
}, 60 * 1000);
orderLockTimer.unref();
const cleanupTimer = setInterval(() => {
  try {
    cleanupUnreferencedUploads(database, env.UPLOAD_DIR);
  } catch (error) {
    console.error('Upload cleanup failed', error);
  }
}, 60 * 60 * 1000);
cleanupTimer.unref();
const server = app.listen(env.PORT, () => {
  console.log(`今天吃什么 backend listening on ${env.PORT}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down`);
  clearInterval(cleanupTimer);
  clearInterval(notificationTimer);
  clearInterval(orderLockTimer);
  server.close(() => {
    database.sqlite.close();
    process.exit(0);
  });
}

process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
