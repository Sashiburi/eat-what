import { Button } from 'antd';
import { Coffee, Moon, Sun } from 'lucide-react';
import type { DashboardMeal, Order } from '@/api/types';
import { MEAL_LABEL } from '@/components/shared/meal';
import { OrderStatusTag } from '@/components/shared/OrderStatusTag';

const MEAL_ICON = { breakfast: Coffee, lunch: Sun, dinner: Moon } as const;

export interface MealStatusCardProps {
  meal: DashboardMeal;
  /** 订单详情（用于展示菜品摘要；详情未就绪时降级为状态文案） */
  detail?: Order | undefined;
  /** 该餐次的提醒时间（来自 /family，可为空） */
  reminders: string[];
  onGoMenu: () => void;
  onViewOrder: (orderId: string) => void;
}

/**
 * 今日页单个餐次状态块（spec.md §8.2）：
 * 待点餐 / 已点餐 / 已锁定 / 用餐结果 四类信息都用 OrderStatusTag 表达，
 * 且始终附带文字，不依赖颜色。
 */
export function MealStatusCard({
  meal,
  detail,
  reminders,
  onGoMenu,
  onViewOrder,
}: MealStatusCardProps) {
  const Icon = MEAL_ICON[meal.mealType];
  const heading =
    reminders.length > 0
      ? `${MEAL_LABEL[meal.mealType]} · 提醒 ${reminders.join(' / ')}`
      : MEAL_LABEL[meal.mealType];

  // 共享菜单摘要：谁点的 + 点了几个菜 + 菜品名（家人之间相互可见）
  const summary = (() => {
    if (!meal.order) {
      return meal.isLocked ? '订单日已过，本餐未点餐' : `固定菜品池 · ${meal.availableDishCount} 道可选`;
    }
    const who = detail ? `${detail.memberNickname} 点的` : '';
    const items = detail?.items;
    if (!items || items.length === 0) return who || '订单已提交';
    const names = items.map((item) => item.dishName);
    const head = names.slice(0, 2).join('、');
    const dishes = names.length > 2 ? `${head} 等 ${names.length} 道` : head;
    return who ? `${who} · ${dishes}` : dishes;
  })();

  return (
    <section className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-3 rounded-lg border border-line bg-surface p-3 min-[380px]:grid-cols-[44px_minmax(0,1fr)_auto]">
      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand-soft">
        <Icon size={20} className="text-brand-ink" aria-hidden="true" />
      </div>

      <div className="min-w-0">
        <p className="font-medium">{heading}</p>
        <p className="mt-1 text-xs text-ink-muted">{summary}</p>
      </div>

      <div className="col-span-2 flex items-center justify-start gap-2 min-[380px]:col-span-1 min-[380px]:flex-col min-[380px]:items-end">
        {meal.order ? (
          <>
            <OrderStatusTag
              status={meal.order.status}
              locked={meal.order.isLocked}
              mealResult={detail?.mealResult ?? null}
            />
            <Button size="small" type="text" onClick={() => onViewOrder(meal.order!.id)}>
              查看菜单
            </Button>
          </>
        ) : meal.isLocked ? (
          <OrderStatusTag status="PENDING" locked mealResult={null} />
        ) : (
          <Button size="small" type="primary" onClick={onGoMenu}>
            去点菜
          </Button>
        )}
      </div>
    </section>
  );
}
