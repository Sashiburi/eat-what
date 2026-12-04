import { useQuery } from '@tanstack/react-query';
import { Button, Card } from 'antd';
import { CircleCheck, RefreshCw, ServerCrash } from 'lucide-react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { SystemStatus } from '@/api/types';

/**
 * 后端连通探测卡片（开发调试用）。
 * 验证链路：页面 → src/api/client.ts → Vite 代理 → 后端 /system/status。
 * Phase 2 起会话初始化（GET /system/status + /auth/me）将接管启动编排。
 */
export function SystemStatusCard() {
  const statusQuery = useQuery({
    queryKey: queryKeys.systemStatus(),
    queryFn: () => api.get<SystemStatus>('/system/status'),
    retry: false,
  });

  return (
    <Card
      title="后端连通探测"
      size="small"
      extra={
        <Button
          size="small"
          icon={<RefreshCw size={16} />}
          loading={statusQuery.isFetching}
          onClick={() => void statusQuery.refetch()}
        >
          重新探测
        </Button>
      }
    >
      {statusQuery.isPending ? (
        <p className="text-sm text-ink-muted">正在请求 /api/v1/system/status …</p>
      ) : statusQuery.isError ? (
        <div className="flex items-start gap-2 text-sm">
          <ServerCrash size={16} className="mt-0.5 text-danger" />
          <div>
            <p>无法连接后端（本地开发需先启动 backend：npm run dev，端口 3000）。</p>
            <p className="text-ink-muted">
              {statusQuery.error instanceof Error ? statusQuery.error.message : '未知错误'}
            </p>
          </div>
        </div>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-ink-muted">setupRequired</dt>
          <dd>{String(statusQuery.data.setupRequired)}</dd>
          <dt className="text-ink-muted">serverDate</dt>
          <dd>{statusQuery.data.serverDate}</dd>
          <dt className="text-ink-muted">timezone</dt>
          <dd>{statusQuery.data.timezone}</dd>
          <dt className="text-ink-muted">apiVersion</dt>
          <dd className="flex items-center gap-1">
            <CircleCheck size={14} className="text-success" />
            {statusQuery.data.apiVersion}
          </dd>
        </dl>
      )}
    </Card>
  );
}
