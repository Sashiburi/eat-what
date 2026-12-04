import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type {
  Dish,
  DishCreateInput,
  DishImagePage,
  DishImageUploadResult,
  DishPatchInput,
  DishType,
  DishTypeCreateInput,
  DishTypePatchInput,
  ResourceStatus,
} from '@/api/types';
import { uploadDishImageWithProgress } from '@/features/dishImages/uploadWithProgress';

/**
 * 管理端（/manage）数据层：菜品、类型、图片库（plan.md Phase 5）。
 * - 所有更新携带 `version`（乐观锁），409 由页面保留输入并显式刷新基线；
 * - 成功后精确失效 dishes / dish-types / dish-images / dashboard，禁止全量刷新。
 */

/** 菜品与类型变更会影响：菜品池查询、类型导航（可用数量）、今日页可选数。 */
function useInvalidateDishDomain(familyId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.dishesRoot(familyId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dishTypesRoot(familyId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboardRoot(familyId) });
  };
}

/** 图片变更：图片库列表 + 菜品（展示地址可能变化）。 */
function useInvalidateImageDomain(familyId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.dishImagesRoot(familyId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dishesRoot(familyId) });
  };
}

/* ── 菜品 ─────────────────────────────────────────────────────────────── */

export function useCreateDish(familyId: string) {
  const invalidate = useInvalidateDishDomain(familyId);
  return useMutation({
    retry: false,
    mutationFn: (input: DishCreateInput) => api.post<Dish>('/dishes', input),
    onSuccess: () => invalidate(),
  });
}

export function useUpdateDish(familyId: string, dishId: string) {
  const invalidate = useInvalidateDishDomain(familyId);
  return useMutation({
    retry: false,
    mutationFn: (input: DishPatchInput) => api.patch<Dish>(`/dishes/${dishId}`, input),
    onSuccess: () => invalidate(),
  });
}

/** 复制菜品：服务端生成「（副本）」并返回新菜品（无请求体）。 */
export function useDuplicateDish(familyId: string) {
  const invalidate = useInvalidateDishDomain(familyId);
  return useMutation({
    retry: false,
    mutationFn: (dishId: string) => api.post<Dish>(`/dishes/${dishId}/duplicate`),
    onSuccess: () => invalidate(),
  });
}

/** 启停菜品：POST /dishes/:id/activate|deactivate，body 只带 version。 */
export function useToggleDishStatus(familyId: string) {
  const invalidate = useInvalidateDishDomain(familyId);
  return useMutation({
    retry: false,
    mutationFn: (vars: { dishId: string; version: number; status: ResourceStatus }) =>
      api.post<{ id: string; status: ResourceStatus; version: number }>(
        `/dishes/${vars.dishId}/${vars.status === 'ACTIVE' ? 'deactivate' : 'activate'}`,
        { version: vars.version },
      ),
    onSuccess: () => invalidate(),
  });
}

/* ── 菜品类型 ─────────────────────────────────────────────────────────── */

/**
 * 管理端类型查询：菜单编辑权限可以不传 mealType（成员查询则必须带），
 * includeInactive=true 时返回停用类型（编辑菜品时需要展示已选的停用类型）。
 */
export function useAllDishTypes(familyId: string, includeInactive = true) {
  return useQuery({
    queryKey: queryKeys.dishTypes(familyId, { includeInactive }),
    queryFn: () =>
      api.get<DishType[]>(`/dish-types${includeInactive ? '?includeInactive=true' : ''}`),
    enabled: Boolean(familyId),
    staleTime: 60_000,
  });
}

export function useCreateDishType(familyId: string) {
  const invalidate = useInvalidateDishDomain(familyId);
  return useMutation({
    retry: false,
    mutationFn: (input: DishTypeCreateInput) => api.post<DishType>('/dish-types', input),
    onSuccess: () => invalidate(),
  });
}

export function useUpdateDishType(familyId: string, dishTypeId: string) {
  const invalidate = useInvalidateDishDomain(familyId);
  return useMutation({
    retry: false,
    mutationFn: (input: DishTypePatchInput) =>
      api.patch<DishType>(`/dish-types/${dishTypeId}`, input),
    onSuccess: () => invalidate(),
  });
}

export function useToggleDishTypeStatus(familyId: string) {
  const invalidate = useInvalidateDishDomain(familyId);
  return useMutation({
    retry: false,
    mutationFn: (vars: { dishTypeId: string; version: number; status: ResourceStatus }) =>
      api.post<{ id: string; status: ResourceStatus; version: number }>(
        `/dish-types/${vars.dishTypeId}/${vars.status === 'ACTIVE' ? 'deactivate' : 'activate'}`,
        { version: vars.version },
      ),
    onSuccess: () => invalidate(),
  });
}

/* ── 图片库 ───────────────────────────────────────────────────────────── */

export function useDishImages(familyId: string, page: number, pageSize = 20) {
  return useQuery({
    queryKey: queryKeys.dishImages(familyId, page, String(pageSize)),
    queryFn: () => api.get<DishImagePage>(`/dish-images?page=${page}&pageSize=${pageSize}`),
    enabled: Boolean(familyId),
    staleTime: 30_000,
  });
}

/** 上传图片（multipart，字段名 file）；onProgress 回调用于进度展示。 */
export function useUploadDishImage(familyId: string) {
  const invalidate = useInvalidateImageDomain(familyId);
  return useMutation({
    retry: false,
    mutationFn: (vars: { file: File; onProgress?: (percent: number) => void }) =>
      uploadDishImageWithProgress(vars.file, vars.onProgress),
    onSuccess: () => invalidate(),
  });
}

export function useDeleteDishImage(familyId: string) {
  const invalidate = useInvalidateImageDomain(familyId);
  return useMutation({
    retry: false,
    mutationFn: (dishImageId: string) =>
      api.delete<{ dishImageId: string; deleted: boolean }>(`/dish-images/${dishImageId}`),
    onSuccess: () => invalidate(),
  });
}

export type { DishImageUploadResult };
