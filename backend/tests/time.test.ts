import { describe, expect, it } from 'vitest';
import { businessDate, businessDateWindow, hasReachedOrderDate, isOrderLocked, isWithinOrderWindow, shiftIsoDate } from '../src/lib/time.js';

describe('business date rules', () => {
  it('uses Asia/Shanghai and exposes today plus three future dates', () => {
    const instant = new Date('2026-09-01T16:30:00.000Z');
    expect(businessDate(instant)).toBe('2026-09-02');
    expect(businessDateWindow(instant)).toEqual([
      '2026-09-02',
      '2026-09-03',
      '2026-09-04',
      '2026-09-05'
    ]);
  });
});

describe('order date lock rules', () => {
  // 上海时间 2026-09-01 23:59:59（订单日 2026-09-02 的 0 点尚未到达）
  const beforeMidnight = new Date('2026-09-01T15:59:59.000Z');
  // 上海时间 2026-09-02 00:00:00（订单日 2026-09-02 的 0 点整）
  const atMidnight = new Date('2026-09-01T16:00:00.000Z');
  // 上海时间 2026-09-02 08:30:00
  const duringOrderDay = new Date('2026-09-02T00:30:00.000Z');
  // 上海时间 2026-09-03 08:30:00（订单日 2026-09-02 已过 24 点）
  const theDayAfter = new Date('2026-09-03T00:30:00.000Z');

  it('does not lock a future order date before its order day', () => {
    expect(isOrderLocked('2026-09-02', beforeMidnight)).toBe(false);
    expect(isOrderLocked('2026-09-03', duringOrderDay)).toBe(false);
  });

  it('keeps the order editable for the whole order day (midnight and daytime)', () => {
    // 新语义：订单日当天 24 点后才锁定，因此当天 0 点整与白天都可修改/取消
    expect(isOrderLocked('2026-09-02', atMidnight)).toBe(false);
    expect(isOrderLocked('2026-09-02', duringOrderDay)).toBe(false);
  });

  it('locks the order once its order day has passed', () => {
    expect(isOrderLocked('2026-09-02', theDayAfter)).toBe(true);
    expect(isOrderLocked('2026-09-01', duringOrderDay)).toBe(true);
  });

  it('treats same-day orders as editable', () => {
    // 上海时间 2026-09-02 08:30 下单的当天订单：当天未过 24 点，仍可修改或取消
    expect(isOrderLocked('2026-09-02', duringOrderDay)).toBe(false);
  });

  it('reports whether the order day has been reached (drives meal-result marking)', () => {
    expect(hasReachedOrderDate('2026-09-02', beforeMidnight)).toBe(false);
    expect(hasReachedOrderDate('2026-09-02', atMidnight)).toBe(true);
    expect(hasReachedOrderDate('2026-09-02', duringOrderDay)).toBe(true);
    // 订单日已过：既已锁定、又仍可标记用餐结果 —— 两者互不冲突
    expect(hasReachedOrderDate('2026-09-02', theDayAfter)).toBe(true);
    expect(isOrderLocked('2026-09-02', theDayAfter)).toBe(true);
  });

  it('allows ordering within today plus three future dates only', () => {
    expect(isWithinOrderWindow('2026-09-02', duringOrderDay)).toBe(true);
    expect(isWithinOrderWindow('2026-09-05', duringOrderDay)).toBe(true);
    expect(isWithinOrderWindow('2026-09-06', duringOrderDay)).toBe(false);
    expect(isWithinOrderWindow('2026-09-01', duringOrderDay)).toBe(false);
  });

  it('shifts iso dates across month boundaries', () => {
    expect(shiftIsoDate('2026-09-30', 1)).toBe('2026-10-01');
    expect(shiftIsoDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftIsoDate('2026-09-02', -1)).toBe('2026-09-01');
  });
});
