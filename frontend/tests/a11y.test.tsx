import { render } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AppShell } from '@/components/layout/AppShell';
import { memberNavItems } from '@/components/layout/navigation';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { LockedBadge } from '@/components/shared/LockedBadge';
import { OrderStatusTag } from '@/components/shared/OrderStatusTag';

async function expectNoViolations(container: HTMLElement) {
  const results = await axe.run(container, {
    rules: {
      // jsdom 无真实渲染，颜色对比度无法计算；对比度由 Playwright 阶段覆盖。
      'color-contrast': { enabled: false },
    },
  });
  const summary = results.violations.map((v) => `${v.id}: ${v.help}`).join('\n');
  expect(results.violations, summary).toHaveLength(0);
}

describe('无障碍（axe-core）', () => {
  it('AppShell + 公共组件组合无自动化可检出的违规', async () => {
    const { container } = render(
      <MemoryRouter>
        <AppShell items={memberNavItems} title="今天吃什么" subtitle="家庭端">
          <OrderStatusTag status="PLACED" locked={false} mealResult={null} />
          <OrderStatusTag status="PLACED" locked mealResult="EATEN" />
          <LockedBadge />
          <EmptyState title="暂无内容" description="稍后再来" />
          <ErrorState error={new Error('示例错误')} onRetry={() => {}} />
        </AppShell>
      </MemoryRouter>,
    );
    await expectNoViolations(container);
  });
});
