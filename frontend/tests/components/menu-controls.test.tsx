import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DateStrip } from '@/components/shared/DateStrip';
import { MealSegmented } from '@/components/shared/MealSegmented';

const dateOptions = [
  { date: '2026-10-08', label: '今天', dayLabel: '10/8' },
  { date: '2026-10-09', label: '明天', dayLabel: '10/9' },
  { date: '2026-10-10', label: '周六', dayLabel: '10/10' },
  { date: '2026-10-11', label: '周日', dayLabel: '10/11' },
];

describe('DateStrip（服务端日期起 4 日）', () => {
  it('渲染四项并标记当前选中', () => {
    render(<DateStrip options={dateOptions} value="2026-10-09" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: /明天/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /今天/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByRole('button')).toHaveLength(4);
  });

  it('点击回调目标日期', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DateStrip options={dateOptions} value="2026-10-08" onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: /周六/ }));
    expect(onChange).toHaveBeenCalledWith('2026-10-10');
  });
});

describe('MealSegmented', () => {
  it('渲染三餐次并标记选中', () => {
    render(<MealSegmented value="dinner" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: '晚餐' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '午餐' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('点击切换餐次', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MealSegmented value="lunch" onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: '早餐' }));
    expect(onChange).toHaveBeenCalledWith('breakfast');
  });

  it('disabled 时点击不触发回调', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MealSegmented value="lunch" onChange={onChange} disabled />);
    await user.click(screen.getByRole('button', { name: '早餐' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
