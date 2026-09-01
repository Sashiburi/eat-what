import { z } from 'zod';

const nickname = z.string().trim().min(1).max(20).transform((value) => value.normalize('NFKC'));

export const setupSchema = z.object({
  familyName: z.string().trim().min(1).max(30),
  adminNickname: nickname
}).strict();

export const joinSchema = z.object({
  inviteCode: z.string().trim().length(6).transform((value) => value.toUpperCase()),
  nickname
}).strict();

export const adminAccessSchema = z.object({ adminNickname: nickname }).strict();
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
  cutoffTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  reminderTimes: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).max(5),
  version: z.number().int().positive()
}).strict();

export type SetupInput = z.infer<typeof setupSchema>;
export type JoinInput = z.infer<typeof joinSchema>;
