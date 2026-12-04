import {
  Home,
  LayoutDashboard,
  NotebookTabs,
  ReceiptText,
  Settings,
  UserRound,
  Utensils,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  key: string;
  label: string;
  path: string;
  icon: LucideIcon;
}

/** 家庭成员端底部导航（spec.md §5.2 / PRD §5.1）。 */
export const memberNavItems: NavItem[] = [
  { key: 'today', label: '今日', path: '/', icon: Home },
  { key: 'menu', label: '点菜', path: '/menu', icon: Utensils },
  { key: 'orders', label: '订单', path: '/orders', icon: ReceiptText },
  { key: 'me', label: '我的', path: '/me', icon: UserRound },
];

/**
 * 管理端导航（PRD §5.2 为四项）。<1024px 渲染为底部导航，≥1024px 为左侧栏。
 * 「菜品池」指向 `/manage/*`（admin 或 canEditMenu 均可访问，spec.md §5.2），
 * 该分支使用同一套 AppShell；家庭图片库与菜品类型入口在菜品池页工具栏中提供。
 */
export const adminNavItems: NavItem[] = [
  { key: 'dashboard', label: '工作台', path: '/admin', icon: LayoutDashboard },
  { key: 'dishes', label: '菜品池', path: '/manage/dishes', icon: NotebookTabs },
  { key: 'orders', label: '订单', path: '/admin/orders', icon: ReceiptText },
  { key: 'settings', label: '设置', path: '/admin/settings', icon: Settings },
];
