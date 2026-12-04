import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { AppShell } from '@/components/layout/AppShell';
import { adminNavItems, memberNavItems } from '@/components/layout/navigation';
import { AdminGate, RequireAuth, RequireMenuEdit } from '@/features/auth/guards';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { RouteErrorPage } from '@/features/system/RouteErrorPage';

const appName = import.meta.env.VITE_APP_NAME || '今天吃什么';

function MemberShell() {
  return (
    <AppShell
      items={memberNavItems}
      variant="member"
      title={appName}
      subtitle="家庭端"
      headerExtra={<NotificationBell />}
    />
  );
}

function AdminShell() {
  return (
    <AppShell
      items={adminNavItems}
      variant="admin"
      title={appName}
      subtitle="管理端"
      headerExtra={<NotificationBell />}
    />
  );
}

/**
 * 路由表（spec.md §5.2）。
 *
 * 性能（plan.md Phase 7）：页面组件全部通过 route.lazy 动态导入，
 * 首屏只加载 Shell + 当前页；切换子路由时 Shell 与顶栏保持挂载。
 *
 * 错误边界：根分组统一挂 errorElement —— 任何页面异常都落到友好错误页，
 * 不再暴露 React Router 默认的技术堆栈（Phase 7「错误摘要」）。
 *
 * 守卫只改善体验，授权最终由服务端判定（403 兜底）：
 * - 公开入口：/join、/admin/setup、/admin/access
 * - 家庭成员端：RequireAuth（含 /notifications 与订单详情）
 * - 管理端：RequireAuth + RequireAdmin
 * - 菜单编辑能力（菜品池/类型/图片库）：RequireAuth + RequireMenuEdit
 */
const router = createBrowserRouter([
  {
    errorElement: <RouteErrorPage />,
    children: [
      {
        path: '/join',
        lazy: async () => ({ Component: (await import('@/features/auth/JoinPage')).JoinPage }),
      },
      {
        path: '/admin/setup',
        lazy: async () => ({ Component: (await import('@/features/auth/SetupPage')).SetupPage }),
      },
      {
        // 旧入口保留兼容：管理员登录 / 初始化已合并到 /admin
        path: '/admin/access',
        element: <Navigate to="/admin" replace />,
      },

      {
        path: '/',
        element: (
          <RequireAuth>
            <MemberShell />
          </RequireAuth>
        ),
        children: [
          {
            index: true,
            lazy: async () => ({
              Component: (await import('@/features/dashboard/TodayPage')).TodayPage,
            }),
          },
          {
            path: 'menu',
            lazy: async () => ({
              Component: (await import('@/features/order-draft/MenuPage')).MenuPage,
            }),
          },
          {
            path: 'orders',
            lazy: async () => ({
              Component: (await import('@/features/orders/OrderListPage')).OrderListPage,
            }),
          },
          {
            path: 'orders/:orderId',
            lazy: async () => ({
              Component: (await import('@/features/orders/OrderDetailPage')).OrderDetailPage,
            }),
          },
          {
            path: 'notifications',
            lazy: async () => ({
              Component: (await import('@/features/notifications/NotificationsPage'))
                .NotificationsPage,
            }),
          },
          {
            path: 'me',
            lazy: async () => ({
              Component: (await import('@/features/profile/ProfilePage')).ProfilePage,
            }),
          },
        ],
      },

      {
        path: '/admin',
        // 未登录时由 AdminGate 直接渲染「初始化管理员账号 / 管理员登录」，不跳转
        element: (
          <AdminGate>
            <AdminShell />
          </AdminGate>
        ),
        children: [
          {
            index: true,
            lazy: async () => ({
              Component: (await import('@/features/admin/AdminDashboardPage')).AdminDashboardPage,
            }),
          },
          {
            path: 'orders',
            lazy: async () => ({
              Component: (await import('@/features/admin/AdminOrderListPage')).AdminOrderListPage,
            }),
          },
          {
            path: 'settings',
            lazy: async () => ({
              Component: (await import('@/features/admin/FamilySettingsPage')).FamilySettingsPage,
            }),
          },
        ],
      },

      {
        path: '/manage',
        element: (
          <RequireAuth>
            <RequireMenuEdit>
              <AdminShell />
            </RequireMenuEdit>
          </RequireAuth>
        ),
        children: [
          { index: true, element: <Navigate to="/manage/dishes" replace /> },
          {
            path: 'dishes',
            lazy: async () => ({
              Component: (await import('@/features/dishes/DishManagePage')).DishManagePage,
            }),
          },
          {
            path: 'dish-types',
            lazy: async () => ({
              Component: (await import('@/features/dishTypes/DishTypeManagePage'))
                .DishTypeManagePage,
            }),
          },
          {
            path: 'dish-images',
            lazy: async () => ({
              Component: (await import('@/features/dishImages/DishImageLibraryPage'))
                .DishImageLibraryPage,
            }),
          },
        ],
      },

      {
        path: '/dev/gallery',
        lazy: async () => ({ Component: (await import('@/features/dev/GalleryPage')).GalleryPage }),
      },
      {
        path: '*',
        lazy: async () => ({
          Component: (await import('@/features/system/NotFoundPage')).NotFoundPage,
        }),
      },
    ],
  },
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
