import dayjs from 'dayjs';
import type { OrderLog } from '@/api/types';

const EVENT_LABEL: Record<string, string> = {
  SUBMIT: '提交订单',
  MODIFY: '修改订单',
  CANCEL: '取消订单',
  MEAL_RESULT: '记录用餐结果',
};

export interface OrderTimelineProps {
  logs: OrderLog[];
}

/** 订单动态时间线（spec.md §8.5）：提交 / 修改 / 取消 / 用餐结果，未知事件回退原文。 */
export function OrderTimeline({ logs }: OrderTimelineProps) {
  if (logs.length === 0) return null;

  return (
    <section aria-label="订单动态" className="rounded-lg border border-line bg-surface p-3">
      <h3 className="text-sm font-medium">订单动态</h3>
      <ol className="mt-2 flex flex-col gap-2">
        {logs.map((log) => (
          <li key={log.id} className="flex gap-3 text-sm">
            <span className="w-20 shrink-0 text-xs text-ink-muted">
              {dayjs(log.createdAt).format('M/D HH:mm')}
            </span>
            <span className="min-w-0 break-words">
              {EVENT_LABEL[log.event] ?? log.event}
              {log.event === 'MEAL_RESULT' && log.toValue
                ? `：${log.toValue === 'EATEN' ? '已用餐' : '未用餐'}`
                : ''}
              {log.reason ? <span className="text-ink-muted">（{log.reason}）</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
