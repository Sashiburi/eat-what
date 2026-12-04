import type { NextFunction, Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import { AppError } from '../../lib/errors.js';
import { pathParam } from '../../lib/http.js';
import { createInviteCode, createSessionToken, hmacSha256, secretsEqual } from '../../lib/crypto.js';
import { addDays, businessDate, nowUtc } from '../../lib/time.js';
import { createUlid } from '../../lib/ids.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { adminAccessSchema, familyPatchSchema, joinSchema, mealSettingSchema, notificationSettingsSchema, preferencePatchSchema, setupSchema, type JoinInput, type SetupInput } from './schema.js';

const sessionCookieName = 'eat_session';
const sessionCookiePattern = /(?:^|;\s*)eat_session=([^;]*)/;

export interface MemberSession {
  id: string;
  familyId: string;
  nickname: string;
  role: 'ADMIN' | 'DINER';
}

function setSessionCookie(res: Response, token: string, env: AppEnv): void {
  const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${sessionCookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${env.SESSION_TTL_DAYS * 86400}${secure}`);
}

function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', `${sessionCookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
}

function readSessionToken(req: Request): string | null {
  const match = req.headers.cookie?.match(sessionCookiePattern);
  return match?.[1] ?? null;
}

function normalizeName(value: string): string {
  return value.trim().normalize('NFKC');
}

function getMemberByToken(req: Request, database: DatabaseHandle, env: AppEnv): MemberSession | null {
  const token = readSessionToken(req);
  if (!token) return null;
  const digest = hmacSha256(env.SESSION_SECRET, token);
  const row = database.sqlite.prepare(`
    SELECT m.id, m.family_id AS familyId, m.nickname, m.role
    FROM sessions s
    JOIN members m ON m.id = s.member_id
    WHERE s.token_digest = ?
      AND s.revoked_at IS NULL
      AND m.active = 1
      AND s.expires_at > ?
      AND s.absolute_expires_at > ?
  `).get(digest, nowUtc(), nowUtc()) as MemberSession | undefined;
  return row ?? null;
}

export function createAuthRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();

  router.get('/system/status', (_req, res) => {
    const familyExists = database.sqlite.prepare('SELECT 1 AS present FROM families LIMIT 1').get() as { present: number } | undefined;
    res.json({
      data: {
        setupRequired: !familyExists,
        serverDate: businessDate(),
        serverTime: nowUtc(),
        timezone: env.TZ,
        apiVersion: '1'
      },
      meta: { requestId: res.locals.requestId }
    });
  });

  router.post('/setup', (req, res, next) => {
    try {
      if (!secretsEqual(req.header('X-Setup-Token') ?? '', env.SETUP_TOKEN)) {
        throw new AppError(401, 'UNAUTHENTICATED', '初始化凭证无效');
      }
      const input = setupSchema.parse(req.body) as SetupInput;
      const inviteCode = createInviteCode();
      const inviteDigest = hmacSha256(env.INVITE_HMAC_SECRET, inviteCode);
      const now = nowUtc();
      const familyId = createUlid();
      const adminId = createUlid();
      const sessionToken = createSessionToken();
      const sessionId = createUlid();
      const sessionDigest = hmacSha256(env.SESSION_SECRET, sessionToken);
      const expiresAt = addDays(new Date(), env.SESSION_TTL_DAYS).toISOString();
      const absoluteExpiresAt = addDays(new Date(), 90).toISOString();
      const initialize = database.sqlite.transaction(() => {
        const existing = database.sqlite.prepare('SELECT 1 FROM families LIMIT 1').get();
        if (existing) throw new AppError(409, 'SYSTEM_ALREADY_INITIALIZED', '系统已经完成初始化');
        database.sqlite.prepare('INSERT INTO families (id, name, invite_code_digest, timezone, version, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').run(familyId, normalizeName(input.familyName), inviteDigest, env.TZ, now, now);
        database.sqlite.prepare('INSERT INTO members (id, family_id, nickname, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').run(adminId, familyId, input.adminNickname, 'ADMIN', now, now);
        for (const [mealType, cutoff] of [['breakfast', '07:30'], ['lunch', '10:30'], ['dinner', '16:30']] as const) {
          database.sqlite.prepare('INSERT INTO meal_settings (id, family_id, meal_type, cutoff_time, reminder_times_json, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)').run(createUlid(), familyId, mealType, cutoff, '[]', now, now);
        }
        database.sqlite.prepare('INSERT INTO sessions (id, member_id, token_digest, expires_at, absolute_expires_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(sessionId, adminId, sessionDigest, expiresAt, absoluteExpiresAt, now, now, now);
        database.sqlite.prepare('INSERT INTO audit_logs (id, family_id, actor_member_id, action, entity_type, entity_id, summary_json, request_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), familyId, adminId, 'SETUP_COMPLETED', 'FAMILY', familyId, JSON.stringify({ familyName: normalizeName(input.familyName) }), String(res.locals.requestId), now, now);
      });
      initialize();
      setSessionCookie(res, sessionToken, env);
      res.status(201).json({ data: { familyId, admin: { id: adminId, nickname: input.adminNickname, role: 'admin' }, inviteCode }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/join', (req, res, next) => {
    try {
      const input = joinSchema.parse(req.body) as JoinInput;
      const family = database.sqlite.prepare('SELECT id FROM families WHERE invite_code_digest = ?').get(hmacSha256(env.INVITE_HMAC_SECRET, input.inviteCode)) as { id: string } | undefined;
      if (!family) throw new AppError(401, 'UNAUTHENTICATED', '邀请码或昵称无效');
      const existing = database.sqlite.prepare("SELECT id, nickname FROM members WHERE family_id = ? AND role = 'DINER' AND active = 1").get(family.id) as { id: string; nickname: string } | undefined;
      if (existing && existing.nickname !== input.nickname) throw new AppError(409, 'DINER_ALREADY_BOUND', '家庭已经绑定另一名孕妇');
      const memberId = existing?.id ?? createUlid();
      const now = nowUtc();
      const token = createSessionToken();
      const sessionId = createUlid();
      const expiresAt = addDays(new Date(), env.SESSION_TTL_DAYS).toISOString();
      const absoluteExpiresAt = addDays(new Date(), 90).toISOString();
      const join = database.sqlite.transaction(() => {
        if (!existing) database.sqlite.prepare('INSERT INTO members (id, family_id, nickname, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').run(memberId, family.id, input.nickname, 'DINER', now, now);
        database.sqlite.prepare('INSERT INTO sessions (id, member_id, token_digest, expires_at, absolute_expires_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(sessionId, memberId, hmacSha256(env.SESSION_SECRET, token), expiresAt, absoluteExpiresAt, now, now, now);
      });
      join();
      setSessionCookie(res, token, env);
      res.status(201).json({ data: { memberId, familyId: family.id, nickname: input.nickname, role: 'diner' }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/admin/access', (req, res, next) => {
    try {
      if (!secretsEqual(req.header('X-Setup-Token') ?? '', env.SETUP_TOKEN)) {
        throw new AppError(401, 'UNAUTHENTICATED', '管理员访问凭证无效');
      }
      const input = adminAccessSchema.parse(req.body);
      const admin = database.sqlite.prepare("SELECT id, family_id AS familyId, nickname FROM members WHERE role = 'ADMIN' AND active = 1 AND nickname = ?").get(input.adminNickname) as { id: string; familyId: string; nickname: string } | undefined;
      if (!admin) throw new AppError(401, 'UNAUTHENTICATED', '管理员昵称无效');
      const now = nowUtc();
      const token = createSessionToken();
      database.sqlite.prepare('INSERT INTO sessions (id, member_id, token_digest, expires_at, absolute_expires_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), admin.id, hmacSha256(env.SESSION_SECRET, token), addDays(new Date(), env.SESSION_TTL_DAYS).toISOString(), addDays(new Date(), 90).toISOString(), now, now, now);
      setSessionCookie(res, token, env);
      res.status(201).json({ data: { memberId: admin.id, familyId: admin.familyId, nickname: admin.nickname, role: 'admin' }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/auth/me', (req, res, next) => {
    try {
      const member = getMemberByToken(req, database, env);
      if (!member) throw new AppError(401, 'UNAUTHENTICATED', '会话无效或已过期');
      res.json({ data: { id: member.id, familyId: member.familyId, nickname: member.nickname, role: member.role.toLowerCase() }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/logout', (req, res, next) => {
    try {
      const token = readSessionToken(req);
      if (token) database.sqlite.prepare('UPDATE sessions SET revoked_at = ?, updated_at = ? WHERE token_digest = ?').run(nowUtc(), nowUtc(), hmacSha256(env.SESSION_SECRET, token));
      clearSessionCookie(res);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  router.get('/family', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      const family = database.sqlite.prepare('SELECT id, name, timezone, version FROM families WHERE id = ?').get(member.familyId) as { id: string; name: string; timezone: string; version: number } | undefined;
      if (!family) throw new AppError(404, 'NOT_FOUND', '家庭不存在');
      const members = database.sqlite.prepare('SELECT id, nickname, lower(role) AS role FROM members WHERE family_id = ? AND active = 1 ORDER BY role').all(member.familyId);
      const mealSettings = database.sqlite.prepare('SELECT meal_type AS mealType, cutoff_time AS cutoffTime, reminder_times_json AS reminderTimesJson, version FROM meal_settings WHERE family_id = ? ORDER BY CASE meal_type WHEN \'breakfast\' THEN 1 WHEN \'lunch\' THEN 2 ELSE 3 END').all(member.familyId) as Array<{ mealType: string; cutoffTime: string; reminderTimesJson: string; version: number }>;
      res.json({ data: { id: family.id, name: family.name, timezone: family.timezone, version: family.version, members, mealSettings: mealSettings.map(({ reminderTimesJson, ...setting }) => ({ ...setting, reminderTimes: JSON.parse(reminderTimesJson) as string[] })) }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/family', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      if (member.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以修改家庭信息');
      const input = familyPatchSchema.parse(req.body);
      const result = database.sqlite.prepare('UPDATE families SET name = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').run(normalizeName(input.familyName), nowUtc(), member.familyId, input.version);
      if (result.changes === 0) throw new AppError(409, 'RESOURCE_VERSION_CONFLICT', '家庭信息已被更新，请刷新后重试');
      res.json({ data: { name: normalizeName(input.familyName), version: input.version + 1 }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/family/invite/rotate', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      if (member.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以轮换邀请码');
      const inviteCode = createInviteCode();
      const result = database.sqlite.prepare('UPDATE families SET invite_code_digest = ?, version = version + 1, updated_at = ? WHERE id = ?').run(hmacSha256(env.INVITE_HMAC_SECRET, inviteCode), nowUtc(), member.familyId);
      if (result.changes !== 1) throw new AppError(404, 'NOT_FOUND', '家庭不存在');
      res.json({ data: { inviteCode }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/preferences', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      if (member.role !== 'DINER') throw new AppError(403, 'FORBIDDEN', '仅孕妇可以访问个人偏好');
      const row = database.sqlite.prepare('SELECT preferences_json AS preferencesJson FROM members WHERE id = ? AND family_id = ?').get(member.id, member.familyId) as { preferencesJson: string } | undefined;
      if (!row) throw new AppError(404, 'NOT_FOUND', '成员不存在');
      res.json({ data: JSON.parse(row.preferencesJson) as unknown, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/preferences', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      if (member.role !== 'DINER') throw new AppError(403, 'FORBIDDEN', '仅孕妇可以修改个人偏好');
      const input = preferencePatchSchema.parse(req.body);
      const preferences = { tasteTags: input.tasteTags, commonNotes: input.commonNotes };
      database.sqlite.prepare('UPDATE members SET preferences_json = ?, updated_at = ? WHERE id = ? AND family_id = ?').run(JSON.stringify(preferences), nowUtc(), member.id, member.familyId);
      res.json({ data: preferences, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/settings/notifications', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      const settings = notificationSettingsSchema.parse(req.body);
      database.sqlite.prepare('UPDATE members SET notification_settings_json = ?, updated_at = ? WHERE id = ? AND family_id = ?').run(JSON.stringify(settings), nowUtc(), member.id, member.familyId);
      res.json({ data: settings, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.put('/settings/meals/:mealType', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      const mealType = pathParam(req.params.mealType);
      if (member.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以修改餐次设置');
      if (!['breakfast', 'lunch', 'dinner'].includes(mealType)) throw new AppError(400, 'VALIDATION_ERROR', '餐次参数无效');
      const input = mealSettingSchema.parse(req.body);
      const result = database.sqlite.prepare('UPDATE meal_settings SET cutoff_time = ?, reminder_times_json = ?, version = version + 1, updated_at = ? WHERE family_id = ? AND meal_type = ? AND version = ?').run(input.cutoffTime, JSON.stringify(input.reminderTimes), nowUtc(), member.familyId, mealType, input.version);
      if (result.changes === 0) throw new AppError(409, 'RESOURCE_VERSION_CONFLICT', '餐次设置已被更新，请刷新后重试');
      res.json({ data: { mealType: mealType, cutoffTime: input.cutoffTime, reminderTimes: input.reminderTimes, version: input.version + 1 }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export function requireMember(database: DatabaseHandle, env: AppEnv) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const member = getMemberByToken(req, database, env);
    if (!member) {
      next(new AppError(401, 'UNAUTHENTICATED', '会话无效或已过期'));
      return;
    }
    res.locals.member = member;
    next();
  };
}
