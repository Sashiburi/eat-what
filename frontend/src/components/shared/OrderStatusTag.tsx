import { CircleCheck, CircleDashed, CircleSlash, Clock3, Lock } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { MealResult, OrderStatus } from '@/api/types';
import { cn } from '@/utils/cn';

export interface OrderStatusTagProps {
  /** 仅 PENDING / PLACED 两种；PENDING 为未落库的展示态（spec.md §6）。 */
  status: OrderStatus;
  /** 订单日已过时由服务端置真。 */
  locked: boolean;
  /** 用餐结果，与 status / locked 相互独立。 */
  mealResult: MealResult | null;
  className?: string;
}

type Tone = 'neutral' | 'placed' | 'locked' | 'success';

const toneClass: Record<Tone, string> = {
  neutral: 'border-line text-ink-muted',
  placed: 'border-placed text-placed',
  locked: 'border-locked text-locked',
  success: 'border-success text-success',
};

function resolveTag(props: Pick<OrderStatusTagProps, 'status' | 'locked' | 'mealResult'>): {
  label: string;
  tone: Tone;
  Icon: LucideIcon;
} {
  // 用餐结果是终态，优先级最高
  if (props.mealResult === 'EATEN') {
    return { label: '已用餐', tone: 'success', Icon: CircleCheck };
  }
  if (props.mealResult === 'UNEATEN') {
    return { label: '未用餐', tone: 'locked', Icon: CircleSlash };
  }
  // 锁定优先于点餐状态：它解释了「为什么不能改」，未点餐与已点餐都可能被锁定，
  // 具体是哪种由上下文文案（如今日页摘要）补充说明（PRD §6.2）。
  if (props.locked) {
    return { label: '已锁定', tone: 'locked', Icon: Lock };
  }
  if (props.status === 'PENDING') {
    return { label: '待点餐', tone: 'neutral', Icon: CircleDashed };
  }
  return { label: '已点餐', tone: 'placed', Icon: Clock3 };
}

/**
 * 订单「状态 + 锁定 + 用餐结果」的组合标签（spec.md §10）。
 * 三者是独立字段，本组件是唯一允许把它们组合为单一可视标签的地方；
 * 始终以「文字 + 图标 + 颜色」三重表达（H5-UI-UX-Design.md §2）。
 */
export function OrderStatusTag({ status, locked, mealResult, className }: OrderStatusTagProps) {
  const { label, tone, Icon } = resolveTag({ status, locked, mealResult });
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border bg-surface px-2 py-1 text-xs whitespace-nowrap',
        toneClass[tone],
        className,
      )}
    >
      <Icon size={14} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
