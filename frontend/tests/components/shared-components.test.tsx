import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { ConfirmActionModal } from '@/components/shared/ConfirmActionModal';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { LockedBadge } from '@/components/shared/LockedBadge';

describe('EmptyState', () => {
  it('渲染标题、说明与操作', () => {
    render(
      <EmptyState
        title="当前餐次暂无可选菜品"
        description="可以调整菜品适用餐次"
        action={<button>查看全部</button>}
      />,
    );
    expect(screen.getByText('当前餐次暂无可选菜品')).toBeInTheDocument();
    expect(screen.getByText('可以调整菜品适用餐次')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '查看全部' })).toBeInTheDocument();
  });
});

describe('ErrorState', () => {
  it('展示 ApiError 的用户文案与 requestId，并提供重试', () => {
    render(
      <ErrorState
        error={
          new ApiError({
            status: 500,
            code: 'INTERNAL',
            message: '服务器开小差了',
            requestId: '01RID123',
          })
        }
        onRetry={() => {}}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('服务器开小差了');
    expect(screen.getByText('请求编号：01RID123')).toBeInTheDocument();
    // 测试未包裹 AppProviders，antd 会给两字中文按钮插入空格（「重 试」）
    expect(screen.getByRole('button', { name: /重\s*试/ })).toBeInTheDocument();
  });

  it('非 ApiError 时展示通用文案且不出现 requestId', () => {
    render(<ErrorState error={new Error('网络断了')} />);
    expect(screen.getByRole('alert')).toHaveTextContent('网络断了');
    expect(screen.queryByText(/请求编号/)).not.toBeInTheDocument();
  });
});

describe('LockedBadge', () => {
  it('以 role=status 暴露锁定语义（不只依赖颜色）', () => {
    render(<LockedBadge />);
    expect(screen.getByRole('status')).toHaveTextContent('订单日当天 24 点后自动锁定，不可修改或取消');
  });

  it('支持自定义说明文案', () => {
    render(<LockedBadge note="该餐次订单日已过，不可点菜或修改" />);
    expect(screen.getByRole('status')).toHaveTextContent('该餐次订单日已过，不可点菜或修改');
  });
});

describe('ConfirmActionModal', () => {
  it('点击确认触发 onConfirm，点击取消触发 onCancel', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmActionModal
        open
        title="确认取消订单？"
        description="取消后需重新点菜"
        confirmText="确认取消"
        danger
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    await user.click(screen.getByRole('button', { name: '确认取消' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    // 未包裹 AppProviders：antd 默认给两字中文按钮插空格（「取 消」），用锚定匹配
    await user.click(screen.getByRole('button', { name: /^取\s*消$/ }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('loading 时点击确认不触发回调（防重复提交）', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmActionModal
        open
        title="标记已用餐"
        loading
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );
    // antd 的 loading 图标带 aria-label，可访问名称形如「loading 确 认」，故不做锚定
    await user.click(screen.getByRole('button', { name: /确\s*认/ }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
