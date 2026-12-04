import { App as AntdApp, Button, Popconfirm } from 'antd';
import dayjs from 'dayjs';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { errorMessage } from '@/api/errorMessages';
import type { Order, OrderItem } from '@/api/types';
import { ErrorState } from '@/components/shared/ErrorState';
import { LockedBadge } from '@/components/shared/LockedBadge';
import { MEAL_LABEL } from '@/components/shared/meal';
import { OrderStatusTag } from '@/components/shared/OrderStatusTag';
import { StickyActionBar } from '@/components/shared/StickyActionBar';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { AddDishDrawer } from './AddDishDrawer';
import { MENU_SYNC_INTERVAL_MS, useCancelOrder, useOrder, useRemoveOrderItem } from './api';
import { CancelOrderModal } from './CancelOrderModal';
import { OrderTimeline } from './OrderTimeline';
import { ReviewSection } from './ReviewSection';

function itemOptionsText(item: OrderItem): string {
  if (item.selectedOptions.length === 0) return '';
  return item.selectedOptions.map((option) => `${option.type === 'ADD' ? '+' : '-'}${option.name}`).join('、');
}

/**
 * 订单详情页（spec.md §8.5）：**家庭共享菜单**。
 * 同一日期 + 餐次的订单由全家共同维护：任何成员都能加菜、移除菜品、修改或取消（订单日未锁定前）。
 * 页面按 MENU_SYNC_INTERVAL_MS 轮询，家人的改动会自动出现（切回页面时也会立即刷新）。
 */
export function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const { member } = useSession();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const familyId = member?.familyId ?? '';

  const orderQuery = useOrder(familyId, orderId, MENU_SYNC_INTERVAL_MS);
  const cancelOrder = useCancelOrder(familyId, orderId);
  const removeItem = useRemoveOrderItem(familyId, orderId);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [addDishOpen, setAddDishOpen] = useState(false);

  if (orderQuery.isPending) {
    return <SplashScreen hint="正在加载订单…" />;
  }

  if (orderQuery.isError) {
    return (
      <ErrorState
        title="订单加载失败"
        error={orderQuery.error}
        onRetry={() => void orderQuery.refetch()}
      />
    );
  }

  const order: Order = orderQuery.data;
  // 共享菜单：不再区分「是否本人」，只要未锁定且状态为已点餐，任何家庭成员都可维护
  const canWrite = order.status === 'PLACED' && !order.locked;
  const modifiedByOther = Boolean(order.lastModifiedByNickname && order.lastModifiedBy);

  const handleCancel = (reason: string) => {
    cancelOrder.mutate(
      { reason, version: order.version },
      {
        onSuccess: () => {
          setCancelOpen(false);
          message.success('订单已取消');
        },
        onError: (error) => message.error(errorMessage(error)),
      },
    );
  };

  const handleRemove = (item: OrderItem) => {
    if (!item.id) return;
    removeItem.mutate(
      { itemId: item.id },
      {
        onSuccess: () => message.success(`已移除「${item.dishName}」`),
        onError: (error) => message.error(errorMessage(error)),
      },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">
            {dayjs(order.orderDate).format('M 月 D 日')} · {MEAL_LABEL[order.mealType]}
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            {order.memberNickname} · {dayjs(order.submittedAt).format('M/D HH:mm')} 提交
          </p>
          {modifiedByOther ? (
            <p className="mt-0.5 text-xs text-ink-muted">
              {order.lastModifiedByNickname} 最后一次修改 ·{' '}
              {dayjs(order.lastModifiedAt).format('M/D HH:mm')}
            </p>
          ) : null}
        </div>
        <OrderStatusTag status={order.status} locked={order.locked} mealResult={order.mealResult} />
      </header>

      {order.locked ? <LockedBadge /> : null}

      {order.status === 'PENDING' ? (
        <p className="rounded-lg border border-line bg-surface-soft p-3 text-sm text-ink-muted">
          订单已取消{order.cancelReason ? `：${order.cancelReason}` : ''}
        </p>
      ) : null}

      <section
        aria-label="菜品清单"
        className="overflow-hidden rounded-lg border border-line bg-surface"
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
          <h3 className="text-sm font-medium">
            共享菜单
            <span className="ml-1 text-xs text-ink-muted">共 {order.items.length} 道菜</span>
          </h3>
          {canWrite ? (
            <Button size="small" type="link" icon={<Plus size={14} />} onClick={() => setAddDishOpen(true)}>
              加菜
            </Button>
          ) : null}
        </div>
        {order.items.map((item, index) => {
          const optionsText = itemOptionsText(item);
          return (
            <div
              key={item.id ?? `${item.dishId ?? 'dish'}-${index}`}
              className="flex items-center gap-3 border-b border-line p-3 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium break-words">{item.dishName}</p>
                {optionsText ? <p className="mt-1 text-xs text-ink-muted">{optionsText}</p> : null}
              </div>
              <span className="shrink-0 text-sm text-ink-muted">× {item.quantity}</span>
              {canWrite ? (
                <Popconfirm
                  title={`从菜单中移除「${item.dishName}」？`}
                  okText="移除"
                  cancelText="再想想"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => handleRemove(item)}
                >
                  <Button
                    type="text"
                    size="small"
                    danger
                    aria-label={`移除 ${item.dishName}`}
                    loading={removeItem.isPending && removeItem.variables?.itemId === item.id}
                  >
                    <Trash2 size={16} />
                  </Button>
                </Popconfirm>
              ) : null}
            </div>
          );
        })}
      </section>

      {order.note ? (
        <p className="rounded-lg border border-line bg-surface p-3 text-sm">
          <span className="text-ink-muted">备注：</span>
          {order.note}
        </p>
      ) : null}

      <section
        aria-label="用餐结果"
        className="rounded-lg border border-line bg-surface p-3 text-sm"
      >
        <h3 className="text-sm font-medium">用餐结果</h3>
        {order.mealResult ? (
          <div className="mt-2 flex flex-col gap-1">
            <p>本餐{order.mealResult === 'EATEN' ? '已用餐' : '未用餐'}</p>
            {order.mealResultNote ? (
              <p className="text-xs text-ink-muted">说明：{order.mealResultNote}</p>
            ) : null}
            {order.mealResultAt ? (
              <p className="text-xs text-ink-muted">
                记录于 {dayjs(order.mealResultAt).format('M/D HH:mm')}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="mt-2 text-xs text-ink-muted">还没有记录用餐结果。</p>
        )}
      </section>

      <OrderTimeline logs={order.logs} />

      <ReviewSection key={order.version} familyId={familyId} order={order} viewerId={member?.id ?? ''} />

      {canWrite ? (
        <StickyActionBar hint={`${order.items.length} 道菜 · v${order.version}`}>
          <Button danger onClick={() => setCancelOpen(true)}>
            取消订单
          </Button>
          <Button
            onClick={() =>
              navigate(`/menu?date=${order.orderDate}&meal=${order.mealType}&orderId=${order.id}`)
            }
          >
            修改订单
          </Button>
          <Button type="primary" onClick={() => setAddDishOpen(true)}>
            加菜
          </Button>
        </StickyActionBar>
      ) : null}

      <AddDishDrawer
        open={addDishOpen}
        familyId={familyId}
        order={order}
        onClose={() => setAddDishOpen(false)}
      />

      <CancelOrderModal
        open={cancelOpen}
        order={order}
        submitting={cancelOrder.isPending}
        error={cancelOrder.isError ? cancelOrder.error : undefined}
        reasonRequired
        onCancel={() => setCancelOpen(false)}
        onConfirm={handleCancel}
      />
    </div>
  );
}
