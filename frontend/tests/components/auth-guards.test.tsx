import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { RequireAdmin, RequireAuth, RequireMenuEdit } from '@/features/auth/guards';
import { useSession } from '@/features/auth/session';
import type { SessionState } from '@/features/auth/session';

vi.mock('@/features/auth/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth/session')>();
  return { ...actual, useSession: vi.fn() };
});

const mockedUseSession = vi.mocked(useSession);

function makeSession(overrides: Partial<SessionState>): SessionState {
  return {
    phase: 'authenticated',
    status: undefined,
    member: null,
    isAdmin: false,
    canEditMenu: false,
    error: null,
    retry: () => {},
    ...overrides,
  };
}

function renderGuarded(
  guard: 'auth' | 'admin' | 'menuEdit',
  session: Partial<SessionState>,
) {
  mockedUseSession.mockReturnValue(makeSession(session));
  const guarded = {
    auth: (
      <RequireAuth>
        <div>受保护内容</div>
      </RequireAuth>
    ),
    admin: (
      <RequireAdmin>
        <div>管理内容</div>
      </RequireAdmin>
    ),
    menuEdit: (
      <RequireMenuEdit>
        <div>菜单编辑内容</div>
      </RequireMenuEdit>
    ),
  }[guard];

  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={guarded} />
        <Route path="/join" element={<div>加入家庭页</div>} />
        <Route path="/admin/setup" element={<div>初始化页</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('RequireAuth', () => {
  it('加载中显示启动占位，不渲染内容', () => {
    renderGuarded('auth', { phase: 'loading' });
    expect(screen.getByText('正在准备…')).toBeInTheDocument();
    expect(screen.queryByText('受保护内容')).not.toBeInTheDocument();
  });

  it('未登录重定向到 /join', () => {
    renderGuarded('auth', { phase: 'anonymous' });
    expect(screen.getByText('加入家庭页')).toBeInTheDocument();
  });

  it('未初始化重定向到 /admin/setup', () => {
    renderGuarded('auth', { phase: 'needs-setup' });
    expect(screen.getByText('初始化页')).toBeInTheDocument();
  });

  it('系统状态获取失败时展示可重试错误', () => {
    renderGuarded('auth', { phase: 'error', error: new Error('网络异常') });
    expect(screen.getByRole('alert')).toHaveTextContent('网络异常');
    expect(screen.getByRole('button', { name: /重\s*试/ })).toBeInTheDocument();
  });

  it('已登录渲染受保护内容', () => {
    renderGuarded('auth', { phase: 'authenticated' });
    expect(screen.getByText('受保护内容')).toBeInTheDocument();
  });
});

describe('RequireAdmin', () => {
  it('普通成员看到权限提示且不渲染内容', () => {
    renderGuarded('admin', { isAdmin: false });
    expect(screen.getByText('需要管理员权限')).toBeInTheDocument();
    expect(screen.queryByText('管理内容')).not.toBeInTheDocument();
  });

  it('管理员渲染内容', () => {
    renderGuarded('admin', { isAdmin: true });
    expect(screen.getByText('管理内容')).toBeInTheDocument();
  });
});

describe('RequireMenuEdit', () => {
  it('无菜单编辑权限的成员看到提示', () => {
    renderGuarded('menuEdit', { canEditMenu: false });
    expect(screen.getByText('没有菜单编辑权限')).toBeInTheDocument();
    expect(screen.queryByText('菜单编辑内容')).not.toBeInTheDocument();
  });

  it('canEditMenu 成员（非管理员）渲染内容', () => {
    renderGuarded('menuEdit', { canEditMenu: true, isAdmin: false });
    expect(screen.getByText('菜单编辑内容')).toBeInTheDocument();
  });
});
