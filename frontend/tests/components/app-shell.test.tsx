import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AppShell } from '@/components/layout/AppShell';
import type { AppShellProps } from '@/components/layout/AppShell';
import { adminNavItems, memberNavItems } from '@/components/layout/navigation';

function renderShell(props: AppShellProps, initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AppShell {...props}>
        <p>页面内容</p>
      </AppShell>
    </MemoryRouter>,
  );
}

describe('AppShell', () => {
  it('成员端渲染四项底部导航，并按当前路由标记激活项', () => {
    renderShell({ items: memberNavItems, variant: 'member', title: '今天吃什么' }, '/menu');
    const nav = screen.getByRole('navigation', { name: '主导航' });
    expect(nav).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /点菜/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: /今日/ })).not.toHaveAttribute('aria-current');
    expect(screen.getByText('页面内容')).toBeInTheDocument();
  });

  it('成员端顶栏渲染标题与副标题', () => {
    renderShell({ items: memberNavItems, title: '今天吃什么', subtitle: '家庭端' });
    expect(screen.getByText('今天吃什么')).toBeInTheDocument();
    expect(screen.getByText('家庭端')).toBeInTheDocument();
  });

  it('管理端同时渲染桌面侧栏与小屏底部导航（jsdom 不做媒体查询）', () => {
    renderShell(
      { items: adminNavItems, variant: 'admin', title: '今天吃什么', subtitle: '管理端' },
      '/admin/orders',
    );
    const navs = screen.getAllByRole('navigation', { name: '管理导航' });
    expect(navs).toHaveLength(2);
    const desktopNav = navs[0]!;
    expect(within(desktopNav).getByRole('link', { name: /订单/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(desktopNav).getByRole('link', { name: /工作台/ })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('管理端根路径只激活工作台（/admin 与 /admin/orders 精确区分）', () => {
    renderShell({ items: adminNavItems, variant: 'admin', title: '今天吃什么' }, '/admin');
    const desktopNav = screen.getAllByRole('navigation', { name: '管理导航' })[0]!;
    expect(within(desktopNav).getByRole('link', { name: /工作台/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(desktopNav).getByRole('link', { name: /菜品池/ })).not.toHaveAttribute(
      'aria-current',
    );
  });
});
