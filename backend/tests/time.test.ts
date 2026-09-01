import { describe, expect, it } from 'vitest';
import { businessDate, businessDateWindow } from '../src/lib/time.js';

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
