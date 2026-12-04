import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

export interface StickyActionBarProps {
  /** 主操作区（按钮等）。 */
  children: ReactNode;
  /** 左侧说明（如「已选 2 道菜」「至少选 1 道菜」）。 */
  hint?: ReactNode;
  className?: string;
}

/**
 * 底部固定主操作栏，吸附在主导航之上并预留安全区
 * （H5-UI-UX-Design.md §4.2：确认栏位于底部主导航之上，内容区已预留空间）。
 * 在 AppShell 的 main（px-3）内使用；负外边距用于让背景通栏。
 */
export function StickyActionBar({ children, hint, className }: StickyActionBarProps) {
  return (
    <div
      className={cn(
        'sticky bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom,0px))] z-20 -mx-3 mt-4 border-t border-line bg-surface px-3 py-3',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        {hint ? <div className="min-w-0 text-sm text-ink-muted">{hint}</div> : <span />}
        <div className="flex shrink-0 items-center gap-2">{children}</div>
      </div>
    </div>
  );
}
