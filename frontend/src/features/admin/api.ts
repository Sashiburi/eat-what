import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type {
  FamilyInfo,
  MealSetting,
  MealType,
  MemberSummary,
  NotificationSettings,
  ReviewSummary,
} from '@/api/types';

/**
 * 管理员域数据层（plan.md Phase 6）：成员、家庭设置、提醒时间、邀请码、评价汇总。
 * 写操作全部 retry: false，成功后精确失效对应领域。
 */

/** GET /family/members：成员列表（管理端与成员端都可读）。 */
export function useFamilyMembers(familyId: string) {
  return useQuery({
    queryKey: queryKeys.members(familyId),
    queryFn: () => api.get<{ items: MemberSummary[] }>('/family/members'),
    enabled: Boolean(familyId),
    staleTime: 60_000,
  });
}

/** PATCH /family/members/:memberId/menu-edit（仅管理员；携带 version）。 */
export function useUpdateMemberMenuEdit(familyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (vars: { memberId: string; canEditMenu: boolean; version: number }) =>
      api.patch<MemberSummary>(`/family/members/${vars.memberId}/menu-edit`, {
        canEditMenu: vars.canEditMenu,
        version: vars.version,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.members(familyId) });
    },
  });
}

/** PATCH /family：家庭名称（携带 version）。 */
export function useUpdateFamily(familyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (vars: { familyName: string; version: number }) =>
      api.patch<FamilyInfo>('/family', vars),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.family(familyId) });
    },
  });
}

/** PUT /settings/meals/:mealType：餐次提醒时间（携带 version）；会影响今日页展示。 */
export function useUpdateMealSetting(familyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (vars: { mealType: MealType; reminderTimes: string[]; version: number }) =>
      api.put<MealSetting>(`/settings/meals/${vars.mealType}`, {
        reminderTimes: vars.reminderTimes,
        version: vars.version,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.family(familyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboardRoot(familyId) });
    },
  });
}

/**
 * PATCH /settings/notifications：通知开关（无 version，按**成员**维度保存）。
 * 成功后刷新会话，使开关显示最新值（familyId 参数保留以便将来扩展家庭级设置）。
 */
export function useUpdateNotificationSettings(familyId: string) {
  const queryClient = useQueryClient();
  void familyId;
  return useMutation({
    retry: false,
    mutationFn: (input: NotificationSettings) =>
      api.patch<NotificationSettings>('/settings/notifications', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.me() });
    },
  });
}

/**
 * POST /family/invite/rotate（仅管理员）。
 * 明文邀请码只在本次响应中出现，必须在页面上做一次性展示并提示保存。
 */
export function useRotateInvite(familyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: () => api.post<{ inviteCode: string }>('/family/invite/rotate'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.family(familyId) });
    },
  });
}

/** GET /admin/reviews/summary（仅管理员）。 */
export function useReviewsSummary(familyId: string) {
  return useQuery({
    queryKey: queryKeys.reviewsSummary(familyId),
    queryFn: () => api.get<{ items: ReviewSummary[] }>('/admin/reviews/summary'),
    enabled: Boolean(familyId),
    staleTime: 60_000,
  });
}
