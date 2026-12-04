import { App as AntdApp, Button } from 'antd';
import { ClipboardList, UtensilsCrossed } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { MEAL_LABEL } from '@/components/shared/meal';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { useDashboard } from '@/features/dashboard/api';
import { useMarkMealResult } from '@/features/orders/api';
import { useFamilyMembers } from './api';
import { MealResultModal, type MealResultTarget } from './MealResultModal';

/**
 * 管理员工作台（spec.md §9.6 / plan.md Phase 6）：
 * 待办分组 = 待记录用餐结果（过期未标记）+ 今日尚未点餐的餐次；
 * 待办项可直接标记用餐结果（服务端禁止重复标记）。
 */
export function AdminDashboardPage() {
  const { member, status } = useSession();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const familyId = member?.familyId ?? '';
  const serverDate = status?.serverDate ?? '';

  const dashboardQuery = useDashboard(familyId, serverDate);
  const membersQuery = useFamilyMembers(familyId);
  const [target, setTarget] = useState<MealResultTarget | null>(null);
  const markMealResult = useMarkMealResult(familyId, target?.orderId ?? '');

  const nicknameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of membersQuery.data?.items ?? []) map.set(item.id, item.nickname);
    return map;
  }, [membersQuery.data]);

  if (dashboardQuery.isPending) {
    return <SplashScreen hint="正在加载待办…" />;
  }

  if (dashboardQuery.isError) {
    return (
      <ErrorState
        title="工作台加载失败"
        error={dashboardQuery.error}
        onRetry={() => void dashboardQuery.refetch()}
      />
    );
  }

  const { pendingOrderCount = 0, todos } = dashboardQuery.data;
  const missingMealResults = todos?.missingMealResults ?? [];
  const todayMissingOrders = todos?.todayMissingOrders ?? [];

  return (
    <div className="flex flex-col gap-4">
      <section className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-line bg-surface p-3">
          <p className="text-xs text-ink-muted">待处理订单</p>
          <p className="mt-1 text-2xl font-semibold">{pendingOrderCount}</p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-3">
          <p className="text-xs text-ink-muted">待记录用餐结果</p>
          <p className="mt-1 text-2xl font-semibold">{missingMealResults.length}</p>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1 text-base font-semibold">
            <UtensilsCrossed size={16} aria-hidden="true" />
            待记录用餐结果
          </h2>
          <Button size="small" type="text" onClick={() => navigate('/admin/orders')}>
            去订单处理
          </Button>
        </div>

        {missingMealResults.length === 0 ? (
          <EmptyState title="没有待记录的用餐结果" description="过期订单都已标记完成。" />
        ) : (
          <div className="flex flex-col gap-2">
            {missingMealResults.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  setTarget({
                    orderId: item.id,
                    orderDate: item.orderDate,
                    mealType: item.mealType,
                    memberNickname: nicknameById.get(item.memberId),
                  })
                }
                className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:bg-surface-soft"
              >
                <span className="min-w-0">
                  <span className="block font-medium">
                    {nicknameById.get(item.memberId) ?? '家庭成员'} ·{' '}
                    {MEAL_LABEL[item.mealType]}
                  </span>
                  <span className="mt-1 block text-xs text-ink-muted">{item.orderDate}</span>
                </span>
                <span className="shrink-0 text-sm text-brand">记录结果</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="flex items-center gap-1 text-base font-semibold">
          <ClipboardList size={16} aria-hidden="true" />
          今日尚未点餐
        </h2>
        {todayMissingOrders.length === 0 ? (
          <EmptyState title="今日餐次都已点齐" description="没有遗漏的餐次。" />
        ) : (
          <div className="flex flex-wrap gap-2">
            {todayMissingOrders.map((item) => (
              <span
                key={item.mealType}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
              >
                {MEAL_LABEL[item.mealType]}未点餐
              </span>
            ))}
          </div>
        )}
      </section>

      <MealResultModal
        open={target !== null}
        target={target}
        submitting={markMealResult.isPending}
        error={markMealResult.isError ? markMealResult.error : undefined}
        onCancel={() => {
          markMealResult.reset();
          setTarget(null);
        }}
        onConfirm={(input) => {
          markMealResult.mutate(input, {
            onSuccess: () => {
              message.success('用餐结果已记录');
              setTarget(null);
              void dashboardQuery.refetch();
            },
          });
        }}
      />
    </div>
  );
}
