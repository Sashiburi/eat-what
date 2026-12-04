import type { ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router';
import { cn } from '@/utils/cn';
import type { NavItem } from './navigation';

export interface AppShellProps {
  items: NavItem[];
  /** member：手机优先，导航固定底部；admin：≥1024px 切换为左侧栏（spec.md §12）。 */
  variant?: 'member' | 'admin';
  title: string;
  subtitle?: string;
  /** 顶栏右侧操作区（提醒入口、头像等）。 */
  headerExtra?: ReactNode;
  /** 作为布局路由使用时省略（自动渲染 Outlet）；独立演示时传入 children。 */
  children?: ReactNode;
}

/** 一级入口需精确匹配，避免 /admin 在 /admin/orders 下误激活（其余按前缀匹配子路由）。 */
function isPrecisePath(path: string): boolean {
  return path === '/' || path === '/admin';
}

export function AppShell({
  items,
  variant = 'member',
  title,
  subtitle,
  headerExtra,
  children,
}: AppShellProps) {
  // 激活态与 aria-current 统一交给 NavLink（end 控制精确/前缀匹配）
  const desktopLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm',
      isActive
        ? 'bg-brand-soft font-medium text-brand-ink'
        : 'text-ink-muted hover:bg-surface hover:text-ink',
    );

  const bottomLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex min-h-[var(--nav-height)] flex-col items-center justify-center gap-1 text-xs',
      isActive ? 'font-medium text-brand' : 'text-ink-muted hover:text-ink',
    );

  return (
    <div className={cn('min-h-dvh bg-canvas', variant === 'admin' && 'lg:pl-44')}>
      {/* 桌面左侧导航：仅管理端且 ≥1024px（spec.md §12） */}
      {variant === 'admin' ? (
        <nav
          aria-label="管理导航"
          className="fixed inset-y-0 left-0 z-40 hidden w-44 flex-col gap-1 overflow-y-auto border-r border-line bg-surface-soft p-2 lg:flex"
        >
          <div className="px-3 py-2">
            <div className="text-base font-semibold">{title}</div>
            {subtitle ? <div className="text-xs text-ink-muted">{subtitle}</div> : null}
          </div>
          {items.map((item) => (
            <NavLink
              key={item.key}
              to={item.path}
              end={isPrecisePath(item.path)}
              className={desktopLinkClass}
            >
              <item.icon size={18} aria-hidden="true" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      ) : null}

      {/* 顶栏：两类端共用，sticky 固定 */}
      <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-3 border-b border-line bg-surface px-4">
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold">{title}</h1>
          {subtitle ? <div className="truncate text-xs text-ink-muted">{subtitle}</div> : null}
        </div>
        {headerExtra ? <div className="flex shrink-0 items-center gap-1">{headerExtra}</div> : null}
      </header>

      {/* 内容区：为固定底部导航与安全区预留空间（spec.md §12） */}
      <main
        className={cn(
          'mx-auto w-full px-3 pt-4 pb-[calc(var(--nav-height)+env(safe-area-inset-bottom,0px)+1.5rem)]',
          variant === 'member' ? 'max-w-[640px]' : 'max-w-[1280px] lg:px-6',
        )}
      >
        {children ?? <Outlet />}
      </main>

      {/* 底部主导航：成员端常驻；管理端仅 <1024px */}
      <nav
        aria-label={variant === 'admin' ? '管理导航' : '主导航'}
        className={cn(
          'fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-surface pb-safe',
          variant === 'admin' && 'lg:hidden',
        )}
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map((item) => (
          <NavLink
            key={item.key}
            to={item.path}
            end={isPrecisePath(item.path)}
            className={bottomLinkClass}
          >
            <item.icon size={20} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
