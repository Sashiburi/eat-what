import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { queryKeys, type OrderListFilters } from '@/api/queryKeys';
import type {
  MealResultBatchInput,
  MealResultInput,
  Order,
  OrderCancelInput,
  OrderCreateInput,
  OrderPatchInput,
  OrderSummary,
  ReviewInput,
} from '@/api/types';
import type { ListResponse } from '@/features/dishes/api';

/**
 * 订单数据层（spec.md §8.5 / §8.6）。
 * **家庭共享菜单**：同一家庭 + 日期 + 餐次只有一份订单，成员之间相互可见、可共同增减菜品。
 * - 列表默认返回全家订单，`scope: 'mine'` 只看我提交的；
 * - 加/删单道菜走增量接口（POST/DELETE /orders/:id/items），**不使用 version 乐观锁**：
 *   全量覆盖会把家人刚加的菜冲掉，增量操作天然并发安全；
 * - 写操作**不自动重试**（spec.md SDD-0.5 #6）：幂等键复用 + loading 由调用方控制；
 * - 成功后按领域精确失效（orders / dashboard），禁止全量刷新。
 */

/** 共享菜单轮询间隔：家人的改动在 15 秒内自动可见（页面隐藏时暂停）。 */
export const MENU_SYNC_INTERVAL_MS = 15_000;

/** GET /orders：默认返回全家共享订单（相互可见）；scope='mine' 只看我提交的。 */
export function useOrders(
  familyId: string,
  params: Omit<OrderListFilters, 'scope'> & { scope?: 'mine' | 'family' } = {},
  enabled = true,
) {
  const filters: OrderListFilters = { scope: 'family', ...params };
  return useQuery({
    queryKey: queryKeys.orders(familyId, filters),
    queryFn: () => {
      const search = new URLSearchParams();
      if (filters.scope === 'mine') search.set('mine', '1');
      if (filters.date) search.set('date', filters.date);
      if (filters.mealType) search.set('mealType', filters.mealType);
      if (filters.status) search.set('status', filters.status);
      if (filters.keyword) search.set('keyword', filters.keyword);
      const qs = search.toString();
      return api.get<ListResponse<OrderSummary>>(`/orders${qs ? `?${qs}` : ''}`);
    },
    enabled: enabled && Boolean(familyId),
    staleTime: 30_000,
  });
}

/**
 * GET /orders/:orderId：含 items 快照、logs 时间线与 review。
 * 传入 refreshIntervalMs 时按间隔轮询，用于共享菜单的「相互可见」。
 */
export function useOrder(familyId: string, orderId: string, refreshIntervalMs?: number) {
  return useQuery({
    queryKey: queryKeys.order(familyId, orderId),
    queryFn: () => api.get<Order>(`/orders/${orderId}`),
    enabled: Boolean(familyId) && Boolean(orderId),
    staleTime: 30_000,
    refetchInterval: refreshIntervalMs,
    refetchOnWindowFocus: true,
  });
}

interface WriteContext {
  familyId: string;
  orderId?: string;
}

/** 写操作统一失效：订单列表 + 该订单详情 + 今日页。 */
function useInvalidateOrders({ familyId, orderId }: WriteContext) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ordersRoot(familyId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboardRoot(familyId) });
    if (orderId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.order(familyId, orderId) });
    }
  };
}

/**
 * POST /orders（需 Idempotency-Key）。
 * 调用方必须在同一提交意图内复用同一个 key；成功后应生成新 key。
 */
export function useCreateOrder(familyId: string) {
  const invalidate = useInvalidateOrders({ familyId });
  return useMutation({
    retry: false,
    mutationFn: (vars: { input: OrderCreateInput; idempotencyKey: string }) =>
      api.post<Order>('/orders', vars.input, { idempotencyKey: vars.idempotencyKey }),
    onSuccess: () => invalidate(),
  });
}

/** PATCH /orders/:orderId（携带 version 乐观锁）。 */
export function useUpdateOrder(familyId: string, orderId: string) {
  const invalidate = useInvalidateOrders({ familyId, orderId });
  return useMutation({
    retry: false,
    mutationFn: (input: OrderPatchInput) => api.patch<Order>(`/orders/${orderId}`, input),
    onSuccess: () => invalidate(),
  });
}

/** 单道菜品入参（共享菜单的加菜）。 */
export type AddOrderItemInput = OrderCreateInput['items'][number];

/**
 * POST /orders/:orderId/items：向共享菜单加一道菜。
 * 增量语义：同菜同选项会自动累加数量（上限 5 份），不会覆盖家人的其他改动。
 */
export function useAddOrderItem(familyId: string, orderId: string) {
  const invalidate = useInvalidateOrders({ familyId, orderId });
  return useMutation({
    retry: false,
    mutationFn: (input: AddOrderItemInput) => api.post<Order>(`/orders/${orderId}/items`, input),
    onSuccess: () => invalidate(),
  });
}

/**
 * DELETE /orders/:orderId/items/:itemId：从共享菜单移除一道菜。
 * 服务端保证至少保留一道菜（最后一道请走取消订单）。
 */
export function useRemoveOrderItem(familyId: string, orderId: string) {
  const invalidate = useInvalidateOrders({ familyId, orderId });
  return useMutation({
    retry: false,
    mutationFn: (vars: { itemId: string }) =>
      api.delete<Order>(`/orders/${orderId}/items/${vars.itemId}`),
    onSuccess: () => invalidate(),
  });
}

/** POST /orders/:orderId/cancel（携带 version；成功后状态回到 PENDING）。 */
export function useCancelOrder(familyId: string, orderId: string) {
  const invalidate = useInvalidateOrders({ familyId, orderId });
  return useMutation({
    retry: false,
    mutationFn: (input: OrderCancelInput) => api.post<Order>(`/orders/${orderId}/cancel`, input),
    onSuccess: () => invalidate(),
  });
}

/** PUT /orders/:orderId/review（首次 201、更新 200；需 mealResult=EATEN 且在 24h 窗口内）。 */
export function useSaveReview(familyId: string, orderId: string) {
  const invalidate = useInvalidateOrders({ familyId, orderId });
  return useMutation({
    retry: false,
    mutationFn: (input: ReviewInput) => api.put<ReviewInput & { orderId: string }>(`/orders/${orderId}/review`, input),
    onSuccess: () => invalidate(),
  });
}

/**
 * POST /orders/:orderId/meal-result（管理员标记用餐结果）。
 * 服务端不可重复标记（已标记返回 422 MEAL_RESULT_ALREADY_SET）。
 */
export function useMarkMealResult(familyId: string, orderId: string) {
  const invalidate = useInvalidateOrders({ familyId, orderId });
  return useMutation({
    retry: false,
    mutationFn: (input: MealResultInput) =>
      api.post<Order>(`/orders/${orderId}/meal-result`, input),
    onSuccess: () => invalidate(),
  });
}

/** PATCH /orders/batch/meal-result（批量标记，最多 50 条）。 */
export function useBatchMarkMealResult(familyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (input: MealResultBatchInput) =>
      api.patch<{ updated: number }>('/orders/batch/meal-result', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.ordersRoot(familyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboardRoot(familyId) });
    },
  });
}
