import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import { AppError } from '../../lib/errors.js';
import { createInviteCode, createSessionToken, hmacSha256, secretsEqual } from '../../lib/crypto.js';
import { addDays, businessDate, nowUtc } from '../../lib/time.js';
import { createUlid } from '../../lib/ids.js';
import type { AppEnv } from '../../config/env.js';
import type { DatabaseHandle } from '../../db/client.js';
import { writeAuditLog } from '../notifications/service.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { adminCredentialsSchema, familyPatchSchema, joinSchema, loginSchema, mealSettingSchema, menuEditPatchSchema, notificationSettingsSchema, preferencePatchSchema, setupSchema, type AdminCredentialsInput, type JoinInput, type LoginInput, type SetupInput } from './schema.js';

const sessionCookieName = 'eat_session';
const sessionCookiePattern = /(?:^|;\s*)eat_session=([^;]*)/;

/**
 * 登录失败的简单内存限流（单实例部署足够）：同一 IP + 用户名 1 分钟内失败 5 次后拒绝，
 * 成功登录后清零。用于挡住管理员账号的暴力破解。
 */
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const LOGIN_MAX_FAILURES = 5;
const LOGIN_WINDOW_MS = 60_000;

function assertLoginAllowed(key: string): void {
  const entry = loginAttempts.get(key);
  if (entry && entry.resetAt > Date.now() && entry.count >= LOGIN_MAX_FAILURES) {
    throw new AppError(429, 'RATE_LIMITED', '尝试次数过多，请 1 分钟后再试');
  }
}

function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }
  entry.count += 1;
}

function clearLoginFailures(key: string): void {
  loginAttempts.delete(key);
}

export interface MemberSession {
  id: string;
  familyId: string;
  nickname: string;
  role: 'ADMIN' | 'MEMBER';
  canEditMenu: boolean;
}

function setSessionCookie(res: Response, token: string, env: AppEnv): void {
  const secure = env.NODE_ENV === 'production' && env.ALLOW_INSECURE_HTTP === '0' ? '; Secure' : '';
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
    SELECT m.id, m.family_id AS familyId, m.nickname, m.role, m.can_edit_menu AS canEditMenu
    FROM sessions s
    JOIN members m ON m.id = s.member_id
    WHERE s.token_digest = ?
      AND s.revoked_at IS NULL
      AND m.active = 1
      AND s.expires_at > ?
      AND s.absolute_expires_at > ?
  `).get(digest, nowUtc(), nowUtc()) as (Omit<MemberSession, 'canEditMenu'> & { canEditMenu: number }) | undefined;
  if (!row) return null;
  return { ...row, canEditMenu: Boolean(row.canEditMenu) };
}

export function createAuthRouter(database: DatabaseHandle, env: AppEnv): Router {
  const router = createRouter();

  router.get('/system/status', (_req, res) => {
    const familyExists = database.sqlite.prepare('SELECT 1 AS present FROM families LIMIT 1').get() as { present: number } | undefined;
    // 已初始化但管理员还没有用户名密码（老数据升级场景）→ 前端引导先用 SETUP_TOKEN 设置凭据
    const adminReady = database.sqlite.prepare("SELECT 1 AS present FROM members WHERE role = 'ADMIN' AND active = 1 AND password_hash IS NOT NULL LIMIT 1").get() as { present: number } | undefined;
    res.json({
      data: {
        setupRequired: !familyExists,
        adminCredentialsRequired: Boolean(familyExists) && !adminReady,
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
        database.sqlite.prepare('INSERT INTO members (id, family_id, nickname, username, password_hash, role, can_edit_menu, active, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?)').run(adminId, familyId, input.adminNickname, input.username, hashPassword(input.password), 'ADMIN', now, now);
        for (const mealType of ['breakfast', 'lunch', 'dinner'] as const) {
          database.sqlite.prepare('INSERT INTO meal_settings (id, family_id, meal_type, reminder_times_json, version, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').run(createUlid(), familyId, mealType, '[]', now, now);
        }
        database.sqlite.prepare('INSERT INTO sessions (id, member_id, token_digest, expires_at, absolute_expires_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(sessionId, adminId, sessionDigest, expiresAt, absoluteExpiresAt, now, now, now);
        writeAuditLog(database, { familyId, actorMemberId: adminId, action: 'SETUP_COMPLETED', entityType: 'FAMILY', entityId: familyId, summary: { familyName: normalizeName(input.familyName) }, requestId: String(res.locals.requestId), now });
      });
      initialize();
      setSessionCookie(res, sessionToken, env);
      res.status(201).json({ data: { familyId, admin: { id: adminId, nickname: input.adminNickname, username: input.username, role: 'admin', canEditMenu: true }, inviteCode }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/join', (req, res, next) => {
    try {
      const input = joinSchema.parse(req.body) as JoinInput;
      const family = database.sqlite.prepare('SELECT id FROM families WHERE invite_code_digest = ?').get(hmacSha256(env.INVITE_HMAC_SECRET, input.inviteCode)) as { id: string } | undefined;
      if (!family) throw new AppError(401, 'UNAUTHENTICATED', '邀请码或昵称无效');
      const existing = database.sqlite.prepare("SELECT id, can_edit_menu AS canEditMenu FROM members WHERE family_id = ? AND role = 'MEMBER' AND active = 1 AND nickname = ?").get(family.id, input.nickname) as { id: string; canEditMenu: number } | undefined;
      const memberId = existing?.id ?? createUlid();
      const canEditMenu = Boolean(existing?.canEditMenu);
      const now = nowUtc();
      const token = createSessionToken();
      const sessionId = createUlid();
      const expiresAt = addDays(new Date(), env.SESSION_TTL_DAYS).toISOString();
      const absoluteExpiresAt = addDays(new Date(), 90).toISOString();
      const join = database.sqlite.transaction(() => {
        if (!existing) database.sqlite.prepare('INSERT INTO members (id, family_id, nickname, role, can_edit_menu, active, version, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 1, 1, ?, ?)').run(memberId, family.id, input.nickname, 'MEMBER', now, now);
        database.sqlite.prepare('INSERT INTO sessions (id, member_id, token_digest, expires_at, absolute_expires_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(sessionId, memberId, hmacSha256(env.SESSION_SECRET, token), expiresAt, absoluteExpiresAt, now, now, now);
      });
      join();
      setSessionCookie(res, token, env);
      res.status(201).json({ data: { memberId, familyId: family.id, nickname: input.nickname, role: 'member', canEditMenu }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  /**
   * 管理员登录：用户名 + 密码。成功后下发会话 Cookie。
   * 会话存在服务端 sessions 表，**不绑定设备**：手机、平板、电脑可各自登录，互不影响。
   * 失败统一返回同一文案（不暴露是用户名还是密码错），并按 IP + 用户名限流。
   */
  router.post('/auth/login', (req, res, next) => {
    try {
      const input = loginSchema.parse(req.body) as LoginInput;
      const attemptKey = `${req.ip ?? 'unknown'}:${input.username}`;
      assertLoginAllowed(attemptKey);
      const admin = database.sqlite.prepare("SELECT id, family_id AS familyId, nickname, username, password_hash AS passwordHash FROM members WHERE role = 'ADMIN' AND active = 1 AND username = ?").get(input.username) as { id: string; familyId: string; nickname: string; username: string; passwordHash: string | null } | undefined;
      if (!admin || !verifyPassword(input.password, admin.passwordHash)) {
        recordLoginFailure(attemptKey);
        throw new AppError(401, 'UNAUTHENTICATED', '用户名或密码不正确');
      }
      clearLoginFailures(attemptKey);
      const now = nowUtc();
      const token = createSessionToken();
      database.sqlite.prepare('INSERT INTO sessions (id, member_id, token_digest, expires_at, absolute_expires_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), admin.id, hmacSha256(env.SESSION_SECRET, token), addDays(new Date(), env.SESSION_TTL_DAYS).toISOString(), addDays(new Date(), 90).toISOString(), now, now, now);
      setSessionCookie(res, token, env);
      writeAuditLog(database, { familyId: admin.familyId, actorMemberId: admin.id, action: 'ADMIN_LOGGED_IN', entityType: 'MEMBER', entityId: admin.id, summary: { username: admin.username }, requestId: String(res.locals.requestId), now });
      res.json({ data: { memberId: admin.id, familyId: admin.familyId, nickname: admin.nickname, username: admin.username, role: 'admin', canEditMenu: true }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  /**
   * 设置 / 重置管理员用户名密码：需要 SETUP_TOKEN（运维凭据）。
   * 用于两种情况：老数据升级（管理员尚无凭据）与忘记密码。
   * 成功后直接登录，并清除该管理员的全部旧会话。
   */
  router.post('/auth/admin/credentials', (req, res, next) => {
    try {
      if (!secretsEqual(req.header('X-Setup-Token') ?? '', env.SETUP_TOKEN)) {
        throw new AppError(401, 'UNAUTHENTICATED', '初始化令牌无效');
      }
      const input = adminCredentialsSchema.parse(req.body) as AdminCredentialsInput;
      const admin = database.sqlite.prepare("SELECT id, family_id AS familyId, nickname FROM members WHERE role = 'ADMIN' AND active = 1 ORDER BY created_at LIMIT 1").get() as { id: string; familyId: string; nickname: string } | undefined;
      if (!admin) throw new AppError(404, 'NOT_FOUND', '管理员不存在，请先完成初始化');
      const taken = database.sqlite.prepare('SELECT 1 AS present FROM members WHERE username = ? AND id <> ?').get(input.username, admin.id) as { present: number } | undefined;
      if (taken) throw new AppError(409, 'USERNAME_TAKEN', '该用户名已被占用');

      const now = nowUtc();
      const token = createSessionToken();
      const nickname = input.nickname ?? admin.nickname;
      database.sqlite.transaction(() => {
        database.sqlite.prepare('UPDATE members SET nickname = ?, username = ?, password_hash = ?, version = version + 1, updated_at = ? WHERE id = ?').run(nickname, input.username, hashPassword(input.password), now, admin.id);
        // 凭据变更后旧会话立即失效（换密码即踢下线）
        database.sqlite.prepare('DELETE FROM sessions WHERE member_id = ?').run(admin.id);
        database.sqlite.prepare('INSERT INTO sessions (id, member_id, token_digest, expires_at, absolute_expires_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(createUlid(), admin.id, hmacSha256(env.SESSION_SECRET, token), addDays(new Date(), env.SESSION_TTL_DAYS).toISOString(), addDays(new Date(), 90).toISOString(), now, now, now);
        writeAuditLog(database, { familyId: admin.familyId, actorMemberId: admin.id, action: 'ADMIN_CREDENTIALS_SET', entityType: 'MEMBER', entityId: admin.id, summary: { username: input.username }, requestId: String(res.locals.requestId), now });
      })();
      setSessionCookie(res, token, env);
      res.status(201).json({ data: { memberId: admin.id, familyId: admin.familyId, nickname, username: input.username, role: 'admin', canEditMenu: true }, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/auth/me', (req, res, next) => {
    try {
      const member = getMemberByToken(req, database, env);
      if (!member) throw new AppError(401, 'UNAUTHENTICATED', '会话无效或已过期');
      // 通知开关保存在成员自身（members.notification_settings_json），
      // 客户端必须能读回当前值才能正确渲染开关；未设置时视为全部开启。
      const row = database.sqlite.prepare('SELECT notification_settings_json AS json FROM members WHERE id = ?').get(member.id) as { json: string } | undefined;
      let stored: Partial<Record<'dishPoolUpdates' | 'orderUpdates' | 'reminders', boolean>> = {};
      try {
        stored = JSON.parse(row?.json ?? '{}') as typeof stored;
      } catch {
        stored = {};
      }
      res.json({
        data: {
          id: member.id,
          familyId: member.familyId,
          nickname: member.nickname,
          role: member.role.toLowerCase(),
          canEditMenu: member.canEditMenu,
          notificationSettings: {
            dishPoolUpdates: stored.dishPoolUpdates ?? true,
            orderUpdates: stored.orderUpdates ?? true,
            reminders: stored.reminders ?? true
          }
        },
        meta: { requestId: res.locals.requestId }
      });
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
      const members = database.sqlite.prepare('SELECT id, nickname, lower(role) AS role, can_edit_menu AS canEditMenu FROM members WHERE family_id = ? AND active = 1 ORDER BY CASE role WHEN \'ADMIN\' THEN 0 ELSE 1 END, nickname COLLATE NOCASE').all(member.familyId) as Array<{ id: string; nickname: string; role: string; canEditMenu: number }>;
      const mealSettings = database.sqlite.prepare('SELECT meal_type AS mealType, reminder_times_json AS reminderTimesJson, version FROM meal_settings WHERE family_id = ? ORDER BY CASE meal_type WHEN \'breakfast\' THEN 1 WHEN \'lunch\' THEN 2 ELSE 3 END').all(member.familyId) as Array<{ mealType: string; reminderTimesJson: string; version: number }>;
      res.json({
        data: {
          id: family.id,
          name: family.name,
          timezone: family.timezone,
          version: family.version,
          members: members.map((row) => ({ ...row, canEditMenu: Boolean(row.canEditMenu) })),
          mealSettings: mealSettings.map(({ reminderTimesJson, ...setting }) => ({ ...setting, reminderTimes: JSON.parse(reminderTimesJson) as string[] }))
        },
        meta: { requestId: res.locals.requestId }
      });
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

  router.get('/family/members', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      const rows = database.sqlite.prepare(`
        SELECT id, nickname, lower(role) AS role, can_edit_menu AS canEditMenu, active, version, created_at AS createdAt
        FROM members
        WHERE family_id = ?
        ORDER BY CASE role WHEN 'ADMIN' THEN 0 ELSE 1 END, nickname COLLATE NOCASE
      `).all(member.familyId) as Array<{ id: string; nickname: string; role: string; canEditMenu: number; active: number; version: number; createdAt: string }>;
      res.json({
        data: { items: rows.map((row) => ({ ...row, canEditMenu: Boolean(row.canEditMenu), active: Boolean(row.active) })) },
        meta: { requestId: res.locals.requestId }
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/family/members/:memberId/menu-edit', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      if (member.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以调整菜单编辑权限');
      const input = menuEditPatchSchema.parse(req.body);
      const target = database.sqlite.prepare('SELECT id, nickname, role, can_edit_menu AS canEditMenu, version FROM members WHERE id = ? AND family_id = ? AND active = 1').get(req.params.memberId, member.familyId) as { id: string; nickname: string; role: string; canEditMenu: number; version: number } | undefined;
      if (!target) throw new AppError(404, 'NOT_FOUND', '成员不存在');
      if (target.role !== 'MEMBER') throw new AppError(422, 'VALIDATION_ERROR', '不能修改管理员的菜单编辑权限');
      const now = nowUtc();
      const result = database.sqlite.transaction(() => {
        const update = database.sqlite.prepare('UPDATE members SET can_edit_menu = ?, version = version + 1, updated_at = ? WHERE id = ? AND family_id = ? AND role = \'MEMBER\' AND version = ?').run(input.canEditMenu ? 1 : 0, now, target.id, member.familyId, input.version);
        if (update.changes === 0) throw new AppError(409, 'RESOURCE_VERSION_CONFLICT', '成员信息已被更新，请刷新后重试');
        writeAuditLog(database, {
          familyId: member.familyId,
          actorMemberId: member.id,
          action: input.canEditMenu ? 'MEMBER_MENU_EDIT_GRANTED' : 'MEMBER_MENU_EDIT_REVOKED',
          entityType: 'MEMBER',
          entityId: target.id,
          summary: { nickname: target.nickname, from: Boolean(target.canEditMenu), to: input.canEditMenu },
          requestId: String(res.locals.requestId),
          now
        });
        return { memberId: target.id, nickname: target.nickname, canEditMenu: input.canEditMenu, version: input.version + 1 };
      })();
      res.json({ data: result, meta: { requestId: res.locals.requestId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/preferences', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
      const row = database.sqlite.prepare('SELECT preferences_json AS preferencesJson FROM members WHERE id = ? AND family_id = ?').get(member.id, member.familyId) as { preferencesJson: string } | undefined;
      if (!row) throw new AppError(404, 'NOT_FOUND', '成员不存在');
      // 存储默认值是 '{}'：这里做一次规范化，保证两个字段**始终是数组**。
      // 旧实现直接回显存储值，新成员会拿到 undefined，客户端读取 .length 即崩溃。
      let stored: { tasteTags?: unknown; commonNotes?: unknown } = {};
      try {
        stored = JSON.parse(row.preferencesJson) as typeof stored;
      } catch {
        stored = {};
      }
      res.json({
        data: {
          tasteTags: Array.isArray(stored.tasteTags) ? stored.tasteTags : [],
          commonNotes: Array.isArray(stored.commonNotes) ? stored.commonNotes : []
        },
        meta: { requestId: res.locals.requestId }
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/preferences', requireMember(database, env), (req, res, next) => {
    try {
      const member = res.locals.member as MemberSession;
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
      if (member.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', '仅管理员可以修改餐次设置');
      const mealTypeParam = String(req.params.mealType);
      if (!['breakfast', 'lunch', 'dinner'].includes(mealTypeParam)) throw new AppError(400, 'VALIDATION_ERROR', '餐次参数无效');
      const input = mealSettingSchema.parse(req.body);
      const result = database.sqlite.prepare('UPDATE meal_settings SET reminder_times_json = ?, version = version + 1, updated_at = ? WHERE family_id = ? AND meal_type = ? AND version = ?').run(JSON.stringify(input.reminderTimes), nowUtc(), member.familyId, mealTypeParam, input.version);
      if (result.changes === 0) throw new AppError(409, 'RESOURCE_VERSION_CONFLICT', '餐次设置已被更新，请刷新后重试');
      res.json({ data: { mealType: mealTypeParam, reminderTimes: input.reminderTimes, version: input.version + 1 }, meta: { requestId: res.locals.requestId } });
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

/**
 * 菜单编辑权限中间件：admin 或 `can_edit_menu=true` 的成员可继续，否则 403。
 * 必须挂在 requireMember 之后。
 */
export function requireMenuEdit(): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const member = res.locals.member as MemberSession | undefined;
    if (!member || (member.role !== 'ADMIN' && !member.canEditMenu)) {
      next(new AppError(403, 'FORBIDDEN', '需要管理员或菜单编辑权限'));
      return;
    }
    next();
  };
}

export function requireAdmin(): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const member = res.locals.member as MemberSession | undefined;
    if (!member || member.role !== 'ADMIN') {
      next(new AppError(403, 'FORBIDDEN', '仅管理员可以执行该操作'));
      return;
    }
    next();
  };
}
