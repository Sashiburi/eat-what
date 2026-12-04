import { useQuery } from '@tanstack/react-query';
import { api, isApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { SessionMember, SystemStatus } from '@/api/types';
import { queryClient } from '@/app/queryClient';

/** GET /system/status：setupRequired 与服务端日期（日期与锁定判断的唯一基线）。 */
export function useSystemStatus() {
  return useQuery({
    queryKey: queryKeys.systemStatus(),
    queryFn: () => api.get<SystemStatus>('/system/status'),
    staleTime: 60_000,
  });
}

/** 未登录（401）不是错误路径：返回 null，由守卫决定进入 setup 还是 join。 */
async function fetchMe(): Promise<SessionMember | null> {
  try {
    return await api.get<SessionMember>('/auth/me');
  } catch (error) {
    if (isApiError(error) && error.status === 401) {
      return null;
    }
    throw error;
  }
}

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me(),
    queryFn: fetchMe,
    retry: false,
    staleTime: 5 * 60_000,
  });
}

export type SessionPhase =
  | 'loading' // 启动编排中
  | 'error' // 系统状态不可用
  | 'needs-setup' // 尚未初始化家庭
  | 'anonymous' // 已初始化但未登录
  | 'authenticated';

export interface SessionState {
  phase: SessionPhase;
  status: SystemStatus | undefined;
  member: SessionMember | null;
  isAdmin: boolean;
  /** 菜单编辑能力 = admin 或已授予 canEditMenu（spec.md §5.2） */
  canEditMenu: boolean;
  error: unknown;
  retry: () => void;
}

/**
 * 启动编排（spec.md §5.1）：先 /system/status 再 /auth/me；
 * 两者都有结果前不渲染业务页面，避免在初始化/登录状态未定时发生错误跳转。
 */
export function useSession(): SessionState {
  const statusQuery = useSystemStatus();
  const meQuery = useMe();

  let phase: SessionPhase = 'loading';
  if (statusQuery.isError) {
    phase = 'error';
  } else if (statusQuery.isSuccess && meQuery.isSuccess) {
    if (meQuery.data !== null) {
      phase = 'authenticated';
    } else if (statusQuery.data.setupRequired) {
      phase = 'needs-setup';
    } else {
      phase = 'anonymous';
    }
  }

  const member = meQuery.data ?? null;

  return {
    phase,
    status: statusQuery.data,
    member,
    isAdmin: member?.role === 'admin',
    canEditMenu: member?.role === 'admin' || member?.canEditMenu === true,
    error: statusQuery.error ?? meQuery.error,
    retry: () => {
      void statusQuery.refetch();
      void meQuery.refetch();
    },
  };
}

/** 会话级 sessionStorage 键前缀（点菜草稿等，Phase 3 起使用）。 */
export const sessionStoragePrefix = 'eatwhat:';

/**
 * 退出登录或成员变化时的原子清理（spec.md §11）：
 * Query 缓存 → Zustand（Phase 3 起）→ 会话级 sessionStorage 草稿。
 * 禁止在清理后复用上一成员的任何数据。
 */
export function clearSessionState(): void {
  queryClient.clear();
  const storage = window.sessionStorage;
  for (let index = storage.length - 1; index >= 0; index -= 1) {
    const key = storage.key(index);
    if (key && key.startsWith(sessionStoragePrefix)) {
      storage.removeItem(key);
    }
  }
}
