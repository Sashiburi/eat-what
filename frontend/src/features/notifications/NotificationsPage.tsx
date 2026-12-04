import { App as AntdApp, Button, Segmented } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '@/api/errorMessages';
import type { Notification } from '@/api/types';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { useMarkAllNotificationsRead, useMarkNotificationRead, useNotifications } from './api';

/** 实体深链（plan.md Phase 6）：订单直接进详情，菜品类实体进对应管理页。 */
function deepLink(item: Notification): string | null {
  if (item.entityType === 'ORDER' && item.entityId) return `/orders/${item.entityId}`;
  if (item.entityType === 'DISH') return '/manage/dishes';
  if (item.entityType === 'DISH_TYPE') return '/manage/dish-types';
  if (item.entityType === 'DISH_IMAGE') return '/manage/dish-images';
  return null;
}

/** 站内提醒（spec.md §9.9）：未读筛选、单条已读、全部已读与实体深链。 */
export function NotificationsPage() {
  const { member } = useSession();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const familyId = member?.familyId ?? '';
  const [unreadOnly, setUnreadOnly] = useState(false);

  const listQuery = useNotifications(familyId, unreadOnly);
  const markRead = useMarkNotificationRead(familyId);
  const markAllRead = useMarkAllNotificationsRead(familyId);

  if (listQuery.isPending) {
    return <SplashScreen hint="正在加载提醒…" />;
  }

  if (listQuery.isError) {
    return (
      <ErrorState
        title="提醒加载失败"
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
      />
    );
  }

  const { items, unreadCount } = listQuery.data;

  const handleOpen = (item: Notification) => {
    if (!item.readAt) markRead.mutate(item.id);
    const target = deepLink(item);
    if (target) navigate(target);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <Segmented
          value={unreadOnly ? 'unread' : 'all'}
          onChange={(value) => setUnreadOnly(value === 'unread')}
          options={[
            { value: 'all', label: '全部' },
            { value: 'unread', label: `未读 (${unreadCount})` },
          ]}
        />
        <Button
          size="small"
          disabled={unreadCount === 0 || markAllRead.isPending}
          loading={markAllRead.isPending}
          onClick={() =>
            markAllRead.mutate(undefined, {
              onSuccess: () => message.success('已全部标为已读'),
              onError: (error) => message.error(errorMessage(error)),
            })
          }
        >
          全部已读
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title={unreadOnly ? '没有未读提醒' : '还没有提醒'}
          description="菜品池更新、订单变动和用餐提醒会出现在这里。"
        />
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleOpen(item)}
              className="flex items-start gap-3 rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:bg-surface-soft"
            >
              <span
                aria-hidden="true"
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.readAt ? 'bg-line' : 'bg-brand'}`}
              />
              <span className="min-w-0 flex-1">
                <span className={`block ${item.readAt ? 'font-normal' : 'font-medium'}`}>
                  {item.title}
                  {item.readAt ? null : <span className="ml-1 text-xs text-brand">未读</span>}
                </span>
                <span className="mt-1 block break-words text-xs text-ink-muted">{item.body}</span>
                <span className="mt-1 block text-xs text-ink-muted">
                  {dayjs(item.createdAt).format('M/D HH:mm')}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
