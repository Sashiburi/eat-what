import { Button } from 'antd';
import { ServerCrash } from 'lucide-react';
import { ApiError } from '@/api/client';
import { cn } from '@/utils/cn';

export interface ErrorStateProps {
  title?: string;
  /** 期望为 ApiError / Error；其它类型显示通用文案。 */
  error?: unknown;
  onRetry?: () => void;
  className?: string;
}

/**
 * 可恢复错误视图（spec.md §7.3）：展示用户可读信息与 requestId，
 * 重试由调用方注入；不暴露堆栈，不自动重试。
 */
export function ErrorState({ title = '加载失败', error, onRetry, className }: ErrorStateProps) {
  const message =
    error instanceof ApiError
      ? error.message
      : error instanceof Error
        ? error.message
        : '网络异常，请稍后重试';
  const requestId = error instanceof ApiError ? error.requestId : undefined;

  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center gap-3 rounded-lg border border-line bg-surface px-4 py-10 text-center',
        className,
      )}
    >
      <ServerCrash size={28} className="text-danger" aria-hidden="true" />
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-sm text-ink-muted">{message}</p>
        {requestId ? <p className="mt-1 text-xs text-ink-muted">请求编号：{requestId}</p> : null}
      </div>
      {onRetry ? <Button onClick={onRetry}>重试</Button> : null}
    </div>
  );
}
