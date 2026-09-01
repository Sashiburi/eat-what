import { z } from 'zod';

const version = z.number().int().positive();

export const dishTypeCreateSchema = z.object({
  name: z.string().trim().normalize().min(1).max(20)
}).strict();

export const dishTypePatchSchema = z.object({
  name: z.string().trim().normalize().min(1).max(20).optional(),
  displayOrder: z.number().int().min(0).optional(),
  version
}).strict();

export const dishTypeActionSchema = z.object({ version }).strict();

export type DishTypePatchInput = z.infer<typeof dishTypePatchSchema>;
