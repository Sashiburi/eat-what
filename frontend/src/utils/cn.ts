import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** 条件类名与 Tailwind 冲突合并的唯一入口（spec.md §2.1）。 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
