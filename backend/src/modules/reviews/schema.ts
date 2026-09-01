import { z } from 'zod';

export const reviewSchema = z.object({
  tasteScore: z.number().int().min(1).max(5),
  satiety: z.enum(['INSUFFICIENT', 'JUST_RIGHT', 'TOO_FULL']),
  eatAgain: z.boolean(),
  comment: z.string().trim().max(100).default('')
}).strict();

export type ReviewInput = z.infer<typeof reviewSchema>;
