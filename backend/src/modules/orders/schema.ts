import { z } from 'zod';

const mealType = z.enum(['breakfast', 'lunch', 'dinner']);
const orderStatus = z.enum(['SUBMITTED', 'SERVED', 'COMPLETED', 'CANCELLED', 'CHANGE_REQUIRED']);

export const orderItemSchema = z.object({
  dishId: z.string().trim().min(1).max(40),
  quantity: z.number().int().min(1).max(5),
  serving: z.union([z.literal(1), z.literal(2)]),
  selectedOptionIds: z.array(z.string().trim().min(1).max(50)).max(20)
}).strict();

export const adminOverrideSchema = z.object({ reason: z.string().trim().min(1).max(200) }).strict();

export const orderCreateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealType,
  expectedAt: z.string().datetime().nullable().optional(),
  note: z.string().trim().max(100).default(''),
  items: z.array(orderItemSchema).min(1).max(20),
  adminOverride: adminOverrideSchema.nullable().default(null)
}).strict().superRefine((value, ctx) => {
  if (new Set(value.items.map((item) => item.dishId)).size !== value.items.length) {
    ctx.addIssue({ code: 'custom', path: ['items'], message: '同一订单中不能重复添加同一道菜' });
  }
});

export const orderPatchSchema = orderCreateSchema.extend({ version: z.number().int().positive() }).strict();

export const orderStatusSchema = z.object({
  targetStatus: orderStatus,
  reason: z.string().trim().max(200).default(''),
  version: z.number().int().positive()
}).strict();

export const orderCancelSchema = z.object({
  reason: z.string().trim().max(200).default(''),
  version: z.number().int().positive()
}).strict();

export type OrderCreateInput = z.infer<typeof orderCreateSchema>;
export type OrderPatchInput = z.infer<typeof orderPatchSchema>;
export type OrderStatusInput = z.infer<typeof orderStatusSchema>;
