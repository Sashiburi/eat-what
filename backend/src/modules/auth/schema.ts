import { z } from 'zod';

const nickname = z.string().trim().min(1).max(20).transform((value) => value.normalize('NFKC'));
const timeString = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/**
 * 管理员用户名：3-32 位字母、数字与 `_ . - @`；统一转小写，
 * 登录时同样归一化，因此输入大写也能登录（降低登录失败概率）。
 */
const username = z
  .string()
  .trim()
  .min(3, '用户名至少 3 位')
  .max(32, '用户名最多 32 位')
  .regex(/^[A-Za-z0-9_.@-]+$/, '用户名只能包含字母、数字与 _ . - @')
  .transform((value) => value.toLowerCase());

/** 管理员密码：8-64 位，且同时包含字母与数字。 */
const password = z
  .string()
  .min(8, '密码至少 8 位')
  .max(64, '密码最多 64 位')
  .regex(/[A-Za-z]/, '密码需包含字母')
  .regex(/\d/, '密码需包含数字');

export const setupSchema = z.object({
  familyName: z.string().trim().min(1).max(30),
  adminNickname: nickname,
  username,
  password
}).strict();

export const joinSchema = z.object({
  inviteCode: z.string().trim().length(6).transform((value) => value.toUpperCase()),
  nickname
}).strict();

/** 登录只做非空校验（不泄露密码规则），由 hash 校验决定成败。 */
export const loginSchema = z.object({
  username,
  password: z.string().min(1).max(64)
}).strict();

/**
 * 用 SETUP_TOKEN 设置 / 重置管理员的用户名、密码与昵称（首次初始化与忘记密码都用它）。
 * `nickname` 可选：传入时一并更新显示昵称。
 */
export const adminCredentialsSchema = z.object({
  username,
  password,
  nickname: nickname.optional()
}).strict();

export const familyPatchSchema = z.object({ familyName: z.string().trim().min(1).max(30), version: z.number().int().positive() }).strict();
export const preferencePatchSchema = z.object({
  tasteTags: z.array(z.string().trim().min(1).max(20)).max(20),
  commonNotes: z.array(z.string().trim().min(1).max(30)).max(20)
}).strict();
export const notificationSettingsSchema = z.object({
  dishPoolUpdates: z.boolean(),
  orderUpdates: z.boolean(),
  reminders: z.boolean()
}).strict();
export const mealSettingSchema = z.object({
  reminderTimes: z.array(timeString).max(5),
  version: z.number().int().positive()
}).strict();
export const menuEditPatchSchema = z.object({
  canEditMenu: z.boolean(),
  version: z.number().int().positive()
}).strict();

export type SetupInput = z.infer<typeof setupSchema>;
export type JoinInput = z.infer<typeof joinSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type AdminCredentialsInput = z.infer<typeof adminCredentialsSchema>;
