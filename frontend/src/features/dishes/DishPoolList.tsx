import type { Dish } from '@/api/types';
import { DishCard } from './DishCard';

export interface DishPoolListProps {
  dishes: Dish[];
  selectedIds: string[];
  disabled?: boolean;
  onToggle: (dishId: string) => void;
}

/** 右侧菜品池列表（spec.md §10）：列表滚动由外层容器承担。 */
export function DishPoolList({ dishes, selectedIds, disabled = false, onToggle }: DishPoolListProps) {
  return (
    <div className="min-w-0 flex-1 overflow-hidden rounded-lg border border-line bg-surface">
      {dishes.map((dish) => (
        <DishCard
          key={dish.id}
          dish={dish}
          selected={selectedIds.includes(dish.id)}
          disabled={disabled}
          onToggle={() => onToggle(dish.id)}
        />
      ))}
    </div>
  );
}
