import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

const validEnv = {
  NODE_ENV: 'test',
  PORT: '3001',
  TZ: 'Asia/Shanghai',
  PUBLIC_BASE_URL: 'http://localhost:3001',
  DATABASE_PATH: './data/test.sqlite',
  UPLOAD_DIR: './data/uploads',
  BACKUP_DIR: './data/backups',
  SETUP_TOKEN: 'a'.repeat(24),
  SESSION_SECRET: 'b'.repeat(32),
  INVITE_HMAC_SECRET: 'c'.repeat(32),
  SESSION_TTL_DAYS: '30',
  TRUST_PROXY: '0',
  LOG_LEVEL: 'silent'
};

describe('loadEnv', () => {
  it('loads a valid environment', () => {
    expect(loadEnv(validEnv).PORT).toBe(3001);
  });

  it('rejects equal session and invite secrets', () => {
    expect(() => loadEnv({ ...validEnv, INVITE_HMAC_SECRET: validEnv.SESSION_SECRET })).toThrow('must be different');
  });

  it('requires HTTPS in production by default', () => {
    expect(() => loadEnv({ ...validEnv, NODE_ENV: 'production' })).toThrow('HTTPS');
  });

  it('allows production HTTP only with the explicit insecure flag', () => {
    const env = loadEnv({ ...validEnv, NODE_ENV: 'production', ALLOW_INSECURE_HTTP: '1' });
    expect(env.ALLOW_INSECURE_HTTP).toBe('1');
  });

  it('still rejects production HTTP when the insecure flag is disabled', () => {
    expect(() => loadEnv({ ...validEnv, NODE_ENV: 'production', ALLOW_INSECURE_HTTP: '0' })).toThrow('HTTPS');
  });
});
