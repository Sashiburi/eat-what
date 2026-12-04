import { cn } from '@/utils/cn';
import type { DateOption } from '@/features/order-draft/useDateOptions';

export interface DateStripProps {
  options: DateOption[];
  value: string;
  onChange: (date: string) => void;
  disabled?: boolean;
}

/** 四日日期条（今天 + 未来 3 天，spec.md §10）。 */
export function DateStrip({ options, value, onChange, disabled = false }: DateStripProps) {
  return (
    <div
      role="group"
      aria-label="选择日期"
      className="grid grid-cols-4 gap-1 rounded-lg bg-surface-soft p-1"
    >
      {options.map((option) => {
        const active = option.date === value;
        return (
          <button
            key={option.date}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option.date)}
            className={cn(
              'flex min-h-11 flex-col items-center justify-center rounded p-1 text-xs transition-colors',
              active
                ? 'border border-line bg-surface font-medium text-ink'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            <span>{option.label}</span>
            <span>{option.dayLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
