import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError, isApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { cn } from '@/utils/cn';

describe('cn()', () => {
  it('合并不冲突的类名', () => {
    expect(cn('text-ink', 'bg-canvas')).toBe('text-ink bg-canvas');
  });

  it('后写的 Tailwind 冲突类名覆盖先写的', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4');
  });

  it('忽略假值并对对象类名生效', () => {
    const shouldHide = false;
    expect(cn('text-sm', shouldHide && 'hidden', undefined, { 'font-medium': true })).toBe(
      'text-sm font-medium',
    );
  });
});

describe('ApiError', () => {
  it('携带状态码、业务错误码与 requestId', () => {
    const error = new ApiError({
      status: 422,
      code: 'ORDER_LOCKED',
      message: '订单已锁定',
      requestId: '01ABC',
    });
    expect(error.status).toBe(422);
    expect(error.code).toBe('ORDER_LOCKED');
    expect(error.requestId).toBe('01ABC');
    expect(isApiError(error, 'ORDER_LOCKED')).toBe(true);
    expect(isApiError(error, 'ORDER_VERSION_CONFLICT')).toBe(false);
    expect(isApiError(new Error('boom'))).toBe(false);
  });
});

describe('queryKeys', () => {
  it('列表键包含 familyId 作用域', () => {
    expect(queryKeys.dishes('fam-1', { mealType: 'lunch' })).toEqual([
      'dishes',
      'fam-1',
      { mealType: 'lunch' },
    ]);
    expect(queryKeys.family('fam-1')).toEqual(['family', 'fam-1']);
  });

  it('dashboard 键按日期区分', () => {
    expect(queryKeys.dashboard('fam-1', '2026-10-08')).not.toEqual(
      queryKeys.dashboard('fam-1', '2026-10-09'),
    );
  });
});

describe('渲染栈（React 19 + Testing Library + jsdom）', () => {
  function Greeting({ name }: { name: string }) {
    return <h1>你好，{name}</h1>;
  }

  it('可以渲染组件并断言可访问角色', () => {
    render(<Greeting name="喵屋" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('你好，喵屋');
  });
});
