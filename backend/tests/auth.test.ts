import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/runMigrations.js';
import type { AppEnv } from '../src/config/env.js';

/**
 * 管理员账号：用户名 + 密码（需求变更）。
 * 覆盖：初始化带凭据、密码登录、错误文案统一、限流、凭据重置、SETUP_TOKEN 校验。
 */
const env: AppEnv = {
  NODE_ENV: 'test',
  PORT: 3003,
  TZ: 'Asia/Shanghai',
  PUBLIC_BASE_URL: 'http://localhost:3003',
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
runMigrations(database);
const app: Express = createApp({ env, database });
const ORIGIN = env.PUBLIC_BASE_URL;

const ADMIN = { username: 'zhangsan', password: 'eatwhat2026' };
const API = '/api/v1';

beforeAll(async () => {
  const response = await request(app)
    .post(`${API}/setup`)
    .set('Origin', ORIGIN)
    .set('X-Setup-Token', env.SETUP_TOKEN)
    .send({ familyName: '喵屋', adminNickname: '爸爸', ...ADMIN });
  expect(response.status).toBe(201);
});

describe('初始化', () => {
  it('缺少 SETUP_TOKEN 时无法初始化', async () => {
    const response = await request(app)
      .post(`${API}/setup`)
      .set('Origin', ORIGIN)
      .send({ familyName: '另一个家', adminNickname: '妈妈', username: 'other', password: 'other2026' });
    expect(response.status).toBe(401);
  });

  it('系统已初始化后 setupRequired=false 且无需再设置凭据', async () => {
    const response = await request(app).get(`${API}/system/status`);
    expect(response.status).toBe(200);
    expect(response.body.data.setupRequired).toBe(false);
    expect(response.body.data.adminCredentialsRequired).toBe(false);
  });

  it('弱密码（无数字）被拒绝', async () => {
    const response = await request(app)
      .post(`${API}/auth/admin/credentials`)
      .set('Origin', ORIGIN)
      .set('X-Setup-Token', env.SETUP_TOKEN)
      .send({ username: 'weakpwd', password: 'onlyletters' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('用户名规则不合法（含空格）被拒绝', async () => {
    const response = await request(app)
      .post(`${API}/auth/admin/credentials`)
      .set('Origin', ORIGIN)
      .set('X-Setup-Token', env.SETUP_TOKEN)
      .send({ username: 'zhang san', password: 'eatwhat2026' });
    expect(response.status).toBe(400);
  });
});

describe('用户名密码登录', () => {
  it('登录成功下发会话 Cookie（不绑定设备，可重复登录）', async () => {
    const first = await request(app).post(`${API}/auth/login`).set('Origin', ORIGIN).send(ADMIN);
    expect(first.status).toBe(200);
    expect(first.headers['set-cookie']?.[0]).toContain('eat_session=');
    expect(first.body.data.role).toBe('admin');

    const second = await request(app).post(`${API}/auth/login`).set('Origin', ORIGIN).send(ADMIN);
    expect(second.status).toBe(200);
  });

  it('用户名大小写不敏感（统一小写归一化）', async () => {
    const response = await request(app)
      .post(`${API}/auth/login`)
      .set('Origin', ORIGIN)
      .send({ username: 'ZhangSan', password: ADMIN.password });
    expect(response.status).toBe(200);
  });

  it('密码错误与用户名不存在返回相同的 401 文案', async () => {
    const wrongPassword = await request(app)
      .post(`${API}/auth/login`)
      .set('Origin', ORIGIN)
      .send({ username: ADMIN.username, password: 'wrong-pass1' });
    const unknownUser = await request(app)
      .post(`${API}/auth/login`)
      .set('Origin', ORIGIN)
      .send({ username: 'nobody', password: 'wrong-pass1' });
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe(unknownUser.body.error.message);
  });

  it('连续失败 5 次后触发限流', async () => {
    for (let index = 0; index < 5; index += 1) {
      await request(app)
        .post(`${API}/auth/login`)
        .set('Origin', ORIGIN)
        .send({ username: 'bruteforce', password: 'wrong-pass1' });
    }
    const blocked = await request(app)
      .post(`${API}/auth/login`)
      .set('Origin', ORIGIN)
      .send({ username: 'bruteforce', password: 'wrong-pass1' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('缺少 Origin 的写请求被拒绝（同源校验）', async () => {
    const response = await request(app).post(`${API}/auth/login`).send(ADMIN);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('登录后可用会话 Cookie 访问 /auth/me', async () => {
    const login = await request(app).post(`${API}/auth/login`).set('Origin', ORIGIN).send(ADMIN);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    const me = await request(app).get(`${API}/auth/me`).set('Cookie', cookies);
    expect(me.status).toBe(200);
    expect(me.body.data.username ?? me.body.data.nickname).toBeTruthy();
    expect(me.body.data.role).toBe('admin');
  });
});

describe('凭据设置 / 重置', () => {
  it('错误的 SETUP_TOKEN 无法设置凭据', async () => {
    const response = await request(app)
      .post(`${API}/auth/admin/credentials`)
      .set('Origin', ORIGIN)
      .set('X-Setup-Token', 'z'.repeat(24))
      .send({ username: 'hacker', password: 'hacker2026' });
    expect(response.status).toBe(401);
  });

  it('重置后新凭据可登录、旧凭据失效，且旧会话被清理', async () => {
    const before = await request(app).post(`${API}/auth/login`).set('Origin', ORIGIN).send(ADMIN);
    const oldCookie = before.headers['set-cookie'] as unknown as string[];

    const rotated = await request(app)
      .post(`${API}/auth/admin/credentials`)
      .set('Origin', ORIGIN)
      .set('X-Setup-Token', env.SETUP_TOKEN)
      .send({ username: 'newadmin', password: 'newpass2026' });
    expect(rotated.status).toBe(201);

    const fresh = await request(app)
      .post(`${API}/auth/login`)
      .set('Origin', ORIGIN)
      .send({ username: 'newadmin', password: 'newpass2026' });
    expect(fresh.status).toBe(200);

    const stale = await request(app)
      .post(`${API}/auth/login`)
      .set('Origin', ORIGIN)
      .send(ADMIN);
    expect(stale.status).toBe(401);

    const revoked = await request(app).get(`${API}/auth/me`).set('Cookie', oldCookie);
    expect(revoked.status).toBe(401);
  });

  it('初始化 / 重设凭据可同时设置昵称（导出页四项之一）', async () => {
    const response = await request(app)
      .post(`${API}/auth/admin/credentials`)
      .set('Origin', ORIGIN)
      .set('X-Setup-Token', env.SETUP_TOKEN)
      .send({ username: 'nicknamed', password: 'nickname2026', nickname: '大聪明他爹' });
    expect(response.status).toBe(201);
    expect(response.body.data.nickname).toBe('大聪明他爹');
    expect(response.body.data.username).toBe('nicknamed');

    // 不带 nickname 时沿用原昵称
    const again = await request(app)
      .post(`${API}/auth/admin/credentials`)
      .set('Origin', ORIGIN)
      .set('X-Setup-Token', env.SETUP_TOKEN)
      .send({ username: 'nicknamed', password: 'nickname2026b' });
    expect(again.status).toBe(201);
    expect(again.body.data.nickname).toBe('大聪明他爹');
  });
});
