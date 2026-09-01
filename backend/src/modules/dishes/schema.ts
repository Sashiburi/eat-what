import { z } from 'zod';

const mealType = z.enum(['breakfast', 'lunch', 'dinner']);
const textList = z.array(z.string().trim().min(1).max(30)).max(30);
const imageUrl = z.string().regex(/^\/uploads\/[A-Za-z0-9_./-]+\.webp$/).nullable();
const dishOption = z.object({ id: z.string().trim().min(1).max(50), name: z.string().trim().min(1).max(30), type: z.enum(['ADD', 'REMOVE']) }).strict();

const dishFields = {
  name: z.string().trim().min(1).max(50),
  imageUrl,
  description: z.string().trim().max(200),
  ingredients: textList,
  tasteTags: textList,
  nutritionTags: textList,
  applicableMeals: z.array(mealType).min(1).max(3),
  dishTypeIds: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
  defaultServing: z.union([z.literal(1), z.literal(2)]),
  servingNote: z.string().trim().max(100),
  options: z.array(dishOption).max(20),
  prepMinutes: z.number().int().min(1).max(600).nullable(),
  displayOrder: z.number().int().min(0),
  recommended: z.boolean(),
  adminNote: z.string().trim().max(200)
};

export const dishCreateSchema = z.object(dishFields).strict().superRefine((value, ctx) => {
  if (new Set(value.applicableMeals).size !== value.applicableMeals.length) ctx.addIssue({ code: 'custom', path: ['applicableMeals'], message: '适用餐次不可重复' });
  if (new Set(value.dishTypeIds).size !== value.dishTypeIds.length) ctx.addIssue({ code: 'custom', path: ['dishTypeIds'], message: '菜品类型不可重复' });
});

export const dishPatchSchema = z.object({ ...dishFields, version: z.number().int().positive() }).partial().extend({ version: z.number().int().positive() }).strict();
export const dishActionSchema = z.object({ version: z.number().int().positive() }).strict();

export type DishCreateInput = z.infer<typeof dishCreateSchema>;
export type DishPatchInput = z.infer<typeof dishPatchSchema>;
