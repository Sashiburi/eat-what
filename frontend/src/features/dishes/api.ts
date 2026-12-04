import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { queryKeys, type DishPoolFilters } from '@/api/queryKeys';
import type { Dish, DishType, MealType } from '@/api/types';

/** 后端列表接口统一返回 { items, total }。 */
export interface ListResponse<T> {
  items: T[];
  total: number;
}

/**
 * GET /dishes（spec.md §8.3）：家庭成员**必须**带有效 mealType，否则 400；
 * 结果按 recommended → displayOrder → createdAt 排序（服务端保证）。
 */
export function useDishPool(familyId: string, filters: DishPoolFilters, enabled = true) {
  return useQuery({
    queryKey: queryKeys.dishes(familyId, filters),
    queryFn: () => api.get<ListResponse<Dish>>(`/dishes?${buildDishQuery(filters)}`),
    enabled: enabled && Boolean(familyId) && Boolean(filters.mealType),
    staleTime: 60_000,
  });
}

/** GET /dish-types：家庭成员必须带 mealType（否则 400）。 */
export function useDishTypes(familyId: string, mealType: MealType | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.dishTypes(familyId, { mealType: mealType ?? undefined }),
    queryFn: () => api.get<DishType[]>(`/dish-types?mealType=${mealType ?? ''}`),
    enabled: enabled && Boolean(familyId) && Boolean(mealType),
    staleTime: 60_000,
  });
}

/**
 * 管理端菜品列表（/manage/dishes）：菜单编辑权限可不传 mealType（成员查询必须带），
 * 且固定 includeInactive=true 以便管理停用菜品。与 useDishPool 共享 query key 空间。
 */
export function useManagedDishes(
  familyId: string,
  filters: Omit<DishPoolFilters, 'includeInactive'> = {},
) {
  const merged: DishPoolFilters = { ...filters, includeInactive: true };
  return useQuery({
    queryKey: queryKeys.dishes(familyId, merged),
    queryFn: () => api.get<ListResponse<Dish>>(`/dishes?${buildDishQuery(merged)}`),
    enabled: Boolean(familyId),
    staleTime: 30_000,
  });
}

export function buildDishQuery(filters: DishPoolFilters): string {
  const params = new URLSearchParams();
  if (filters.mealType) params.set('mealType', filters.mealType);
  if (filters.dishTypeId) params.set('dishTypeId', filters.dishTypeId);
  if (filters.keyword) params.set('keyword', filters.keyword);
  if (filters.tasteTag) params.set('tasteTag', filters.tasteTag);
  if (filters.nutritionTag) params.set('nutritionTag', filters.nutritionTag);
  if (filters.maxPrepMinutes != null) {
    params.set('maxPrepMinutes', String(filters.maxPrepMinutes));
  }
  if (filters.includeInactive) params.set('includeInactive', 'true');
  return params.toString();
}
