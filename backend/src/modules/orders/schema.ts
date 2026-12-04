import { z } from 'zod';

const mealType = z.enum(['breakfast', 'lunch', 'dinner']);

export const orderItemSchema = z.object({
  dishId: z.string().trim().min(1).max(40),
  quantity: z.number().int().min(1).max(5),
  selectedOptionIds: z.array(z.string().trim().min(1).max(50)).max(20)
}).strict();

export const adminOverrideSchema = z.object({ reason: z.string().trim().min(1).max(200) }).strict();

export const orderCreateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealType,
  note: z.string().trim().max(100).default(''),
  items: z.array(orderItemSchema).min(1).max(20),
  adminOverride: adminOverrideSchema.nullable().default(null)
}).strict().superRefine((value, ctx) => {
  if (new Set(value.items.map((item) => item.dishId)).size !== value.items.length) {
    ctx.addIssue({ code: 'custom', path: ['items'], message: '同一订单中不能重复添加同一道菜' });
  }
});

export const orderPatchSchema = orderCreateSchema.extend({ version: z.number().int().positive() }).strict();

export const orderCancelSchema = z.object({
  reason: z.string().trim().max(200).default(''),
  version: z.number().int().positive()
}).strict();

export const mealResultSchema = z.object({
  result: z.enum(['EATEN', 'UNEATEN']),
  note: z.string().trim().min(1).max(200).optional()
}).strict();

export const mealResultBatchSchema = z.object({
  orderIds: z.array(z.string().trim().min(1).max(40)).min(1).max(50),
  result: z.enum(['EATEN', 'UNEATEN']),
  note: z.string().trim().min(1).max(200).optional()
}).strict();

export type OrderCreateInput = z.infer<typeof orderCreateSchema>;
export type OrderPatchInput = z.infer<typeof orderPatchSchema>;
export type MealResultInput = z.infer<typeof mealResultSchema>;
/** 单道菜品入参：共享菜单的「加一道菜」直接复用（去掉订单级字段）。 */
export type OrderItemInput = z.infer<typeof orderItemSchema>;
