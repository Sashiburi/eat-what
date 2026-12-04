import { describe, expect, it, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db/client.js';
import type { AppEnv } from '../src/config/env.js';

const env: AppEnv = {
  NODE_ENV: 'test',
  PORT: 3001,
  TZ: 'Asia/Shanghai',
  PUBLIC_BASE_URL: 'http://localhost:3001',
  DATABASE_PATH: ':memory:',
  UPLOAD_DIR: './data/uploads',
  BACKUP_DIR: './data/backups',
  SETUP_TOKEN: 'a'.repeat(24),
  SESSION_SECRET: 'b'.repeat(32),
  INVITE_HMAC_SECRET: 'c'.repeat(32),
  SESSION_TTL_DAYS: 30,
  TRUST_PROXY: 0,
  LOG_LEVEL: 'silent',
  ALLOW_INSECURE_HTTP: '0'
};

const database = createDatabase(env);
const app = createApp({ env, database });

afterEach(() => {
  database.sqlite.exec('PRAGMA optimize');
});

describe('health endpoints', () => {
  it('returns live status with request id', async () => {
    const response = await request(app).get('/health/live');
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('ok');
    expect(response.headers['x-request-id']).toBeTruthy();
  });

  it('reports not ready before migrations are applied', async () => {
    const response = await request(app).get('/health/ready');
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('SERVICE_NOT_READY');
  });

  it('returns a safe error for unknown routes', async () => {
    const response = await request(app).get('/unknown');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.message).not.toContain('Not found');
  });
});
