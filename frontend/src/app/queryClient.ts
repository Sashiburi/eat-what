import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';

/**
 * 全局 QueryClient：GET 最多重试 2 次；写操作不自动重试（spec.md §7.3）。
 *
 * 401 全局处理：任意请求收到 UNAUTHENTICATED 时把会话缓存置为未登录，
 * 路由守卫据此统一跳转入口页，页面无需各自处理会话过期。
 * 切换成员或退出登录时必须调用 clearSessionState() 原子清空缓存（spec.md §11）。
 */
function handleUnauthenticated(error: unknown): void {
  if (isApiError(error) && error.status === 401) {
    queryClient.setQueryData(queryKeys.me(), null);
  }
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleUnauthenticated }),
  mutationCache: new MutationCache({ onError: handleUnauthenticated }),
  defaultOptions: {
    queries: {
      retry: 2,
      staleTime: 15_000,
    },
    mutations: {
      retry: 0,
    },
  },
});
