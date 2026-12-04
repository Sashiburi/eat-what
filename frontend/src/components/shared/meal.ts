import type { MealType } from '@/api/types';

/**
 * 餐次常量（多页面共用）。
 * 单独成文件以保持组件文件的 Fast Refresh 边界（只导出组件）。
 */
export const MEAL_LABEL: Record<MealType, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
};

/** 餐次切换顺序（早餐 → 午餐 → 晚餐）。 */
export const MEAL_OPTIONS: Array<{ value: MealType; label: string }> = [
  { value: 'breakfast', label: MEAL_LABEL.breakfast },
  { value: 'lunch', label: MEAL_LABEL.lunch },
  { value: 'dinner', label: MEAL_LABEL.dinner },
];
