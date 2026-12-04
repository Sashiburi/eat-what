import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { Preferences } from '@/api/types';

/** PATCH /preferences 的请求体（≤20 项，口味标签每项 ≤20 字、常用备注每项 ≤30 字）。 */
export interface PreferenceInput {
  tasteTags: string[];
  commonNotes: string[];
}

/** GET /preferences：口味标签与常用备注（确认抽屉的快捷备注来源）。 */
export function usePreferences(familyId: string) {
  return useQuery({
    queryKey: queryKeys.preferences(familyId),
    queryFn: () => api.get<Preferences>('/preferences'),
    enabled: Boolean(familyId),
    staleTime: 5 * 60_000,
  });
}

/** PATCH /preferences：整体替换（无 version，服务端按数组全量写入）。 */
export function useUpdatePreferences(familyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (input: PreferenceInput) => api.patch<Preferences>('/preferences', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.preferencesRoot(familyId) });
    },
  });
}
