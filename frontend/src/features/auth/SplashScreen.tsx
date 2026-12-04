import { Spin } from 'antd';

/**
 * 启动编排占位：结构稳定、无跳动，避免加载期间闪烁或误跳转（NFR-PERF-01）。
 */
export function SplashScreen({ hint = '正在准备…' }: { hint?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas">
      <Spin size="large" />
      <p className="text-sm text-ink-muted">{hint}</p>
    </div>
  );
}
