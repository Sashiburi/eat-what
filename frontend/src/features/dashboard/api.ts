import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { Dashboard, FamilyInfo } from '@/api/types';

/** GET /dashboard：成员看自己的订单；admin / canEditMenu 额外得到待办（spec.md §8.2）。 */
export function useDashboard(familyId: string, date: string) {
  return useQuery({
    queryKey: queryKeys.dashboard(familyId, date),
    queryFn: () => api.get<Dashboard>(`/dashboard?date=${date}`),
    enabled: Boolean(familyId) && Boolean(date),
    staleTime: 60_000,
  });
}

/** GET /family：家庭信息（名称、餐次提醒时间等）。 */
export function useFamily(familyId: string) {
  return useQuery({
    queryKey: queryKeys.family(familyId),
    queryFn: () => api.get<FamilyInfo>('/family'),
    enabled: Boolean(familyId),
    staleTime: 5 * 60_000,
  });
}
