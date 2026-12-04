import dayjs from 'dayjs';
import { useMemo } from 'react';
import { useSession } from '@/features/auth/session';

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export interface DateOption {
  /** YYYY-MM-DD（服务端日期口径） */
  date: string;
  /** 今天 / 明天 / 周X */
  label: string;
  /** M/D */
  dayLabel: string;
}

/**
 * 服务端日期起共 4 日（今天 + 未来 3 天，spec.md §8.3）。
 * 日期一律以 /system/status 的 serverDate 为基线，不使用浏览器本地日期。
 */
export function useDateOptions(): DateOption[] {
  const { status } = useSession();
  const serverDate = status?.serverDate;

  return useMemo(() => {
    if (!serverDate) return [];
    const base = dayjs(serverDate);
    return Array.from({ length: 4 }, (_, offset) => {
      const day = base.add(offset, 'day');
      return {
        date: day.format('YYYY-MM-DD'),
        label: offset === 0 ? '今天' : offset === 1 ? '明天' : WEEKDAY_LABELS[day.day()]!,
        dayLabel: day.format('M/D'),
      };
    });
  }, [serverDate]);
}
