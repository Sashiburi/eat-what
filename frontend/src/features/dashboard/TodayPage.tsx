import { useQueries } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { MealType, Order } from '@/api/types';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { MENU_SYNC_INTERVAL_MS } from '@/features/orders/api';
import { useDashboard, useFamily } from './api';
import { MealStatusCard } from './MealStatusCard';

/**
 * 今日页（spec.md §8.2）：服务端日期下三个餐次的状态与入口。
 * 家庭共享菜单：订单摘要按餐次懒取详情（最多 3 次，缓存与订单页共用），
 * 并按 MENU_SYNC_INTERVAL_MS 轮询，家人的改动会自动出现。
 */
export function TodayPage() {
  const { member, status } = useSession();
  const navigate = useNavigate();
  const familyId = member?.familyId ?? '';
  const serverDate = status?.serverDate ?? '';

  const dashboardQuery = useDashboard(familyId, serverDate);
  const familyQuery = useFamily(familyId);

  // GET /family 的 mealSettings 是**数组**（Phase 7 联调校正），先建索引再按餐次取提醒时间
  const reminderByMeal = useMemo(() => {
    const map = new Map<MealType, string[]>();
    for (const item of familyQuery.data?.mealSettings ?? []) {
      map.set(item.mealType, item.reminderTimes);
    }
    return map;
  }, [familyQuery.data]);

  const orderIds = useMemo(
    () =>
      (dashboardQuery.data?.meals ?? [])
        .map((meal) => meal.order?.id)
        .filter((id): id is string => Boolean(id)),
    [dashboardQuery.data],
  );

  const detailQueries = useQueries({
    queries: orderIds.map((orderId) => ({
      queryKey: queryKeys.order(familyId, orderId),
      queryFn: () => api.get<Order>(`/orders/${orderId}`),
      enabled: Boolean(familyId),
      staleTime: 60_000,
      // 共享菜单相互可见：定期拉取家人对菜单的改动（页面隐藏时暂停）
      refetchInterval: MENU_SYNC_INTERVAL_MS,
    })),
  });

  const detailById = useMemo(() => {
    const map = new Map<string, Order>();
    orderIds.forEach((orderId, index) => {
      const data = detailQueries[index]?.data;
      if (data) map.set(orderId, data);
    });
    return map;
  }, [orderIds, detailQueries]);

  if (dashboardQuery.isPending) {
    return <SplashScreen hint="正在加载今日餐次…" />;
  }

  if (dashboardQuery.isError) {
    return (
      <ErrorState
        title="今日信息加载失败"
        error={dashboardQuery.error}
        onRetry={() => void dashboardQuery.refetch()}
      />
    );
  }

  const meals = dashboardQuery.data.meals;

  if (meals.length === 0) {
    return (
      <EmptyState
        title="还没有配置餐次"
        description="管理员可以在「设置」中配置餐次与提醒时间。"
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">今天想吃什么？</h2>
          <p className="mt-1 text-xs text-ink-muted">
            全家共用一份菜单，随时可以加菜或删菜 · 订单日当天 24 点后自动锁定
          </p>
        </div>
        <span className="shrink-0 text-xs text-ink-muted">
          {serverDate ? dayjs(serverDate).format('M 月 D 日') : ''}
        </span>
      </header>

      {meals.map((meal) => (
        <MealStatusCard
          key={meal.mealType}
          meal={meal}
          detail={meal.order ? detailById.get(meal.order.id) : undefined}
          reminders={reminderByMeal.get(meal.mealType) ?? []}
          onGoMenu={() => navigate(`/menu?date=${serverDate}&meal=${meal.mealType}`)}
          onViewOrder={(orderId) => navigate(`/orders/${orderId}`)}
        />
      ))}
    </div>
  );
}
