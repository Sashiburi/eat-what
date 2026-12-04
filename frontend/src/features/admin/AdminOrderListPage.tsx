import { App as AntdApp, Button, Segmented } from 'antd';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { MealType, OrderSummary } from '@/api/types';
import { DateStrip } from '@/components/shared/DateStrip';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { MEAL_LABEL } from '@/components/shared/meal';
import { MealSegmented } from '@/components/shared/MealSegmented';
import { OrderStatusTag } from '@/components/shared/OrderStatusTag';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { useDateOptions } from '@/features/order-draft/useDateOptions';
import { useMarkMealResult, useOrders } from '@/features/orders/api';
import { useFamilyMembers } from './api';
import { MealResultModal, type MealResultTarget } from './MealResultModal';

type StatusFilter = 'PLACED' | 'PENDING' | 'ALL';

/**
 * 管理员订单处理（spec.md §9.6 / plan.md Phase 6）：
 * 按日期（服务端 4 日）与餐次筛选全部成员的订单，标记用餐结果（不可重复）。
 * 锁定的订单仍可标记用餐结果（锁定只禁止修改/取消，不禁止记录结果）。
 */
export function AdminOrderListPage() {
  const { member, status } = useSession();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const familyId = member?.familyId ?? '';
  const serverDate = status?.serverDate ?? '';
  const dateOptions = useDateOptions();

  const [date, setDate] = useState(serverDate);
  const [mealType, setMealType] = useState<MealType>('lunch');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('PLACED');
  const [target, setTarget] = useState<MealResultTarget | null>(null);

  const ordersQuery = useOrders(familyId, {
    date: date || undefined,
    mealType,
    status: statusFilter === 'ALL' ? undefined : statusFilter,
  });
  const membersQuery = useFamilyMembers(familyId);
  const markMealResult = useMarkMealResult(familyId, target?.orderId ?? '');

  const nicknameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of membersQuery.data?.items ?? []) map.set(item.id, item.nickname);
    return map;
  }, [membersQuery.data]);

  if (ordersQuery.isPending) {
    return <SplashScreen hint="正在加载订单…" />;
  }

  if (ordersQuery.isError) {
    return (
      <ErrorState
        title="订单加载失败"
        error={ordersQuery.error}
        onRetry={() => void ordersQuery.refetch()}
      />
    );
  }

  const orders: OrderSummary[] = ordersQuery.data.items;

  return (
    <div className="flex flex-col gap-3">
      <DateStrip options={dateOptions} value={date || serverDate} onChange={setDate} />
      <MealSegmented value={mealType} onChange={setMealType} />
      <Segmented
        value={statusFilter}
        onChange={(value) => setStatusFilter(value as StatusFilter)}
        options={[
          { value: 'PLACED', label: '已下单' },
          { value: 'PENDING', label: '已取消' },
          { value: 'ALL', label: '全部' },
        ]}
      />

      {orders.length === 0 ? (
        <EmptyState
          title="该筛选下没有订单"
          description="换个日期或餐次看看，或查看「全部」状态。"
        />
      ) : (
        <div className="flex flex-col gap-2">
          {orders.map((order) => (
            <article
              key={order.id}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {nicknameById.get(order.memberId) ?? order.memberNickname} ·{' '}
                  {MEAL_LABEL[order.mealType]}
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  {dayjs(order.orderDate).format('M 月 D 日')}
                  {order.submittedAt ? ` · ${dayjs(order.submittedAt).format('M/D HH:mm')} 提交` : ''}
                  {order.mealResult
                    ? ` · 已记录：${order.mealResult === 'EATEN' ? '已用餐' : '未用餐'}`
                    : ''}
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <OrderStatusTag
                  status={order.status}
                  locked={order.locked}
                  mealResult={order.mealResult}
                />
                {order.status === 'PLACED' ? (
                  <Button
                    size="small"
                    disabled={order.mealResult !== null}
                    onClick={() =>
                      setTarget({
                        orderId: order.id,
                        orderDate: order.orderDate,
                        mealType: order.mealType,
                        memberNickname:
                          nicknameById.get(order.memberId) ?? order.memberNickname,
                      })
                    }
                  >
                    {order.mealResult ? '已记录' : '记录结果'}
                  </Button>
                ) : null}
                <Button
                  size="small"
                  type="text"
                  onClick={() => navigate(`/orders/${order.id}`)}
                >
                  详情
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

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
              void ordersQuery.refetch();
            },
          });
        }}
      />
    </div>
  );
}
