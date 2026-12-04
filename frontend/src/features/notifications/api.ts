import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { Notification } from '@/api/types';

export interface NotificationList {
  items: Notification[];
  unreadCount: number;
}

/** 轮询间隔（plan.md Phase 6：前台轮询；页面不可见时 React Query 自动暂停）。 */
export const NOTIFICATION_POLL_MS = 30_000;

/**
 * GET /notifications：按接收人返回最近 100 条。
 * refetchIntervalInBackground 保持默认 false —— 后台标签页停止轮询，回到前台自动恢复。
 */
export function useNotifications(familyId: string, unreadOnly = false) {
  return useQuery({
    queryKey: queryKeys.notifications(familyId, unreadOnly),
    queryFn: () =>
      api.get<NotificationList>(`/notifications${unreadOnly ? '?unreadOnly=true' : ''}`),
    enabled: Boolean(familyId),
    refetchInterval: NOTIFICATION_POLL_MS,
    refetchIntervalInBackground: false,
    staleTime: 15_000,
  });
}

/** POST /notifications/:id/read（幂等：服务端用 COALESCE 保留首次已读时间）。 */
export function useMarkNotificationRead(familyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (notificationId: string) =>
      api.post<{ id: string; readAt: string }>(`/notifications/${notificationId}/read`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications', familyId] });
    },
  });
}

/** POST /notifications/read-all。 */
export function useMarkAllNotificationsRead(familyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: () => api.post<{ read: boolean }>('/notifications/read-all'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications', familyId] });
    },
  });
}
