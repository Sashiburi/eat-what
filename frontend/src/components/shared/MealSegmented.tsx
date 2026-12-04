import type { MealType } from '@/api/types';
import { cn } from '@/utils/cn';
import { MEAL_OPTIONS } from './meal';

export interface MealSegmentedProps {
  value: MealType;
  onChange: (meal: MealType) => void;
  disabled?: boolean;
}

/** 早餐/午餐/晚餐切换（spec.md §10）。 */
export function MealSegmented({ value, onChange, disabled = false }: MealSegmentedProps) {
  return (
    <div
      role="group"
      aria-label="选择餐次"
      className="grid grid-cols-3 gap-1 rounded-lg bg-surface-soft p-1"
    >
      {MEAL_OPTIONS.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-11 rounded px-2 text-sm transition-colors',
              active
                ? 'border border-line bg-surface font-medium text-ink'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
