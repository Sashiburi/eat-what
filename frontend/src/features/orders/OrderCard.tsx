import dayjs from 'dayjs';
import { ChevronRight } from 'lucide-react';
import type { OrderSummary } from '@/api/types';
import { MEAL_LABEL } from '@/components/shared/meal';
import { OrderStatusTag } from '@/components/shared/OrderStatusTag';

export interface OrderCardProps {
  order: OrderSummary;
  onClick: () => void;
}

/**
 * 订单列表项（spec.md §8.5）。
 * 家庭共享菜单：展示提交人，以及「谁在什么时候改过这份菜单」，方便成员相互确认。
 * 列表接口不返回菜品明细，因此卡片不展示菜品，摘要见详情页。
 */
export function OrderCard({ order, onClick }: OrderCardProps) {
  const modifiedByOther = Boolean(order.lastModifiedByNickname && order.lastModifiedAt);
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:bg-surface-soft"
    >
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {dayjs(order.orderDate).format('M 月 D 日')} · {MEAL_LABEL[order.mealType]}
        </p>
        <p className="mt-1 truncate text-xs text-ink-muted">
          {order.memberNickname} 提交
          {order.submittedAt ? ` · ${dayjs(order.submittedAt).format('M/D HH:mm')}` : ''}
          {order.status === 'PENDING' ? ' · 已取消' : ''}
        </p>
        {order.dishNames ? (
          <p className="mt-0.5 truncate text-xs text-ink-muted">
            {order.itemCount} 道菜 · {order.dishNames}
          </p>
        ) : null}
        {modifiedByOther ? (
          <p className="mt-0.5 truncate text-xs text-ink-muted">
            {order.lastModifiedByNickname} 改过 · {dayjs(order.lastModifiedAt).format('M/D HH:mm')}
          </p>
        ) : null}
      </div>
      <OrderStatusTag status={order.status} locked={order.locked} mealResult={order.mealResult} />
      <ChevronRight size={16} className="shrink-0 text-ink-muted" aria-hidden="true" />
    </button>
  );
}
