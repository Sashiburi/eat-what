import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { AdminEntryPage } from './AdminEntryPage';
import { SplashScreen } from './SplashScreen';
import { useSession } from './session';

/**
 * 三层守卫（spec.md §5.2）：只改善体验，授权最终由服务端判定（403 兜底）。
 * - RequireAuth：未登录 → /join；未初始化 → /admin/setup
 * - RequireAdmin：仅 admin
 * - RequireMenuEdit：admin 或 canEditMenu
 * 三者可嵌套使用，支持 children 或作为布局路由（Outlet）。
 */

function CenteredNotice({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[640px] p-4">{children}</div>;
}

export function RequireAuth({ children }: { children?: ReactNode }) {
  const session = useSession();
  const location = useLocation();

  if (session.phase === 'loading') {
    return <SplashScreen />;
  }

  if (session.phase === 'error') {
    return (
      <CenteredNotice>
        <ErrorState title="无法连接服务" error={session.error} onRetry={session.retry} />
      </CenteredNotice>
    );
  }

  if (session.phase === 'needs-setup') {
    return <Navigate to="/admin/setup" replace />;
  }

  if (session.phase === 'anonymous') {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to="/join" replace state={{ from }} />;
  }

  return <>{children ?? <Outlet />}</>;
}

export function RequireAdmin({ children }: { children?: ReactNode }) {
  const session = useSession();

  if (session.phase === 'loading') {
    return <SplashScreen />;
  }

  if (!session.isAdmin) {
    return (
      <CenteredNotice>
        <EmptyState title="需要管理员权限" description="该页面仅家庭管理员可用，请联系管理员。" />
      </CenteredNotice>
    );
  }

  return <>{children ?? <Outlet />}</>;
}

/**
 * 管理端入口守卫（挂在 `/admin`）：未登录时**直接渲染管理员入口表单**，
 * 而不是像 RequireAuth 那样跳转到 /join —— 让 /admin 同时承担
 * 「初始化管理员账号」与「管理员登录」两个职责。
 */
export function AdminGate({ children }: { children?: ReactNode }) {
  const session = useSession();

  if (session.phase === 'loading') {
    return <SplashScreen />;
  }

  if (session.phase === 'error') {
    return (
      <CenteredNotice>
        <ErrorState title="无法连接服务" error={session.error} onRetry={session.retry} />
      </CenteredNotice>
    );
  }

  if (session.phase === 'needs-setup') {
    return <Navigate to="/admin/setup" replace />;
  }

  if (session.phase === 'anonymous') {
    return <AdminEntryPage />;
  }

  if (!session.isAdmin) {
    return (
      <CenteredNotice>
        <EmptyState
          title="需要管理员权限"
          description="该页面仅家庭管理员可用。家庭成员请访问底部导航中的「今日 / 点菜 / 订单」。"
        />
      </CenteredNotice>
    );
  }

  return <>{children ?? <Outlet />}</>;
}

export function RequireMenuEdit({ children }: { children?: ReactNode }) {
  const session = useSession();

  if (session.phase === 'loading') {
    return <SplashScreen />;
  }

  if (!session.canEditMenu) {
    return (
      <CenteredNotice>
        <EmptyState
          title="没有菜单编辑权限"
          description="可以让管理员在「成员管理」中为你开启菜单编辑权限。"
        />
      </CenteredNotice>
    );
  }

  return <>{children ?? <Outlet />}</>;
}
