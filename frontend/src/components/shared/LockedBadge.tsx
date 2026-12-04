import { Lock } from 'lucide-react';
import { cn } from '@/utils/cn';

export interface LockedBadgeProps {
  /** 说明文案；默认使用订单日锁定语义（spec.md §6）。 */
  note?: string;
  className?: string;
}

/**
 * 「已锁定」统一标识与只读提示（spec.md §8.3 点菜页 / §8.5 订单详情）。
 * 锁定后所有写入口必须同时禁用并展示本提示，不能只用灰色表达。
 */
export function LockedBadge({
  note = '订单日当天 24 点后自动锁定，不可修改或取消',
  className,
}: LockedBadgeProps) {
  return (
    <div
      role="status"
      className={cn(
        'flex items-center gap-2 rounded-lg border border-line bg-surface-soft px-3 py-2 text-xs text-locked',
        className,
      )}
    >
      <Lock size={16} aria-hidden="true" />
      <span>{note}</span>
    </div>
  );
}
