import { AppError } from './errors.js';

/**
 * Express 5 types route params as `string | string[] | undefined` because its
 * params index signature also covers repeated values. A value captured from a
 * `:name` route segment is always exactly one string at runtime, so this
 * narrows it for callers that need `string`.
 */
export function pathParam(value: string | string[] | undefined): string {
  if (typeof value !== 'string') throw new AppError(400, 'VALIDATION_ERROR', '路径参数无效');
  return value;
}
