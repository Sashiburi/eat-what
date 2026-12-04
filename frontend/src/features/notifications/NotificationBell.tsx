import { Bell } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useSession } from '@/features/auth/session';
import { useNotifications } from './api';

/**
 * 顶栏提醒入口（plan.md Phase 6）：显示未读数，点击进入提醒列表。
 * 数据由 useNotifications 的轮询提供（页面不可见时自动暂停）。
 */
export function NotificationBell() {
  const { member } = useSession();
  const navigate = useNavigate();
  const listQuery = useNotifications(member?.familyId ?? '');
  const unreadCount = listQuery.data?.unreadCount ?? 0;

  return (
    <button
      type="button"
      onClick={() => navigate('/notifications')}
      aria-label={unreadCount > 0 ? `提醒，${unreadCount} 条未读` : '提醒'}
      className="relative flex h-9 w-9 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
    >
      <Bell size={18} aria-hidden="true" />
      {unreadCount > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-medium text-white">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      ) : null}
    </button>
  );
}
