import { Inbox } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: LucideIcon;
  /** 下一步操作（如「查看全部」「去点菜」）。 */
  action?: ReactNode;
  className?: string;
}

/** 空状态统一视图（菜品池为空、无适用菜品、无订单、无评价等，spec.md §10）。 */
export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-3 rounded-lg border border-line bg-surface px-4 py-10 text-center',
        className,
      )}
    >
      <Icon size={28} className="text-ink-muted" aria-hidden="true" />
      <div>
        <p className="font-medium">{title}</p>
        {description ? <p className="mt-1 text-sm text-ink-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
