import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrderStatusTag } from '@/components/shared/OrderStatusTag';

describe('OrderStatusTag（状态 + 锁定 + 用餐结果的组合映射）', () => {
  it('PENDING（未落库的展示态）渲染「待点餐」', () => {
    render(<OrderStatusTag status="PENDING" locked={false} mealResult={null} />);
    expect(screen.getByText('待点餐')).toBeInTheDocument();
  });

  it('未点餐但已锁定：显示「已锁定」（锁定优先于待点餐，PRD §6.2）', () => {
    render(<OrderStatusTag status="PENDING" locked mealResult={null} />);
    expect(screen.getByText('已锁定')).toBeInTheDocument();
    expect(screen.queryByText('待点餐')).not.toBeInTheDocument();
  });

  it('PLACED 且未锁定渲染「已点餐」', () => {
    render(<OrderStatusTag status="PLACED" locked={false} mealResult={null} />);
    expect(screen.getByText('已点餐')).toBeInTheDocument();
  });

  it('锁定且未记录用餐结果渲染「已锁定」', () => {
    render(<OrderStatusTag status="PLACED" locked mealResult={null} />);
    expect(screen.getByText('已锁定')).toBeInTheDocument();
    expect(screen.queryByText('已点餐')).not.toBeInTheDocument();
  });

  it('用餐结果优先于锁定展示，且二者互斥呈现', () => {
    const { rerender } = render(<OrderStatusTag status="PLACED" locked mealResult="EATEN" />);
    expect(screen.getByText('已用餐')).toBeInTheDocument();
    expect(screen.queryByText('已锁定')).not.toBeInTheDocument();

    rerender(<OrderStatusTag status="PLACED" locked mealResult="UNEATEN" />);
    expect(screen.getByText('未用餐')).toBeInTheDocument();
    expect(screen.queryByText('已用餐')).not.toBeInTheDocument();
  });
});
