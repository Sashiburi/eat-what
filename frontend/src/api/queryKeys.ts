import type { MealType } from './types';

/**
 * 集中式 Query key 工厂（spec.md §11）。
 * 所有列表键必须包含 familyId 作用域；写操作成功后按领域精确失效，禁止全量刷新。
 */

export interface DishPoolFilters {
  mealType?: MealType;
  dishTypeId?: string;
  keyword?: string;
  tasteTag?: string;
  nutritionTag?: string;
  maxPrepMinutes?: number;
  includeInactive?: boolean;
}

export interface DishTypeFilters {
  mealType?: MealType;
  includeInactive?: boolean;
}

export interface OrderListFilters {
  scope: 'mine' | 'family';
  date?: string;
  mealType?: MealType;
  status?: 'PENDING' | 'PLACED';
  keyword?: string;
  page?: number;
}

export const queryKeys = {
  systemStatus: () => ['system-status'] as const,
  me: () => ['me'] as const,
  family: (familyId: string) => ['family', familyId] as const,
  members: (familyId: string) => ['members', familyId] as const,
  dashboard: (familyId: string, date: string) => ['dashboard', familyId, date] as const,
  dishes: (familyId: string, filters: DishPoolFilters) => ['dishes', familyId, filters] as const,
  dish: (familyId: string, dishId: string) => ['dish', familyId, dishId] as const,
  dishTypes: (familyId: string, filters: DishTypeFilters) =>
    ['dish-types', familyId, filters] as const,
  dishImages: (familyId: string, page: number, sort?: string) =>
    ['dish-images', familyId, { page, sort }] as const,
  orders: (familyId: string, filters: OrderListFilters) => ['orders', familyId, filters] as const,
  order: (familyId: string, orderId: string) => ['order', familyId, orderId] as const,
  /** 写操作成功后按领域前缀失效（invalidateQueries 会匹配同前缀的全部 key） */
  ordersRoot: (familyId: string) => ['orders', familyId] as const,
  dashboardRoot: (familyId: string) => ['dashboard', familyId] as const,
  preferencesRoot: (familyId: string) => ['preferences', familyId] as const,
  dishesRoot: (familyId: string) => ['dishes', familyId] as const,
  dishTypesRoot: (familyId: string) => ['dish-types', familyId] as const,
  dishImagesRoot: (familyId: string) => ['dish-images', familyId] as const,
  review: (orderId: string) => ['review', orderId] as const,
  reviewsSummary: (familyId: string) => ['reviews-summary', familyId] as const,
  notifications: (familyId: string, unreadOnly: boolean) =>
    ['notifications', familyId, { unreadOnly }] as const,
  preferences: (familyId: string) => ['preferences', familyId] as const,
};
