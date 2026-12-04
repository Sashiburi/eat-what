import type { DishType } from '@/api/types';
import { cn } from '@/utils/cn';

export interface DishTypeNavProps {
  types: DishType[];
  /** null 表示「全部」 */
  activeId: string | null;
  totalCount: number;
  disabled?: boolean;
  onSelect: (id: string | null) => void;
}

/**
 * 左侧固定宽度（84px）类型导航（spec.md §8.3 / H5 §4.2）。
 * 首项「全部」置顶；类型数量为服务端按餐次计算的可用菜品数。
 */
export function DishTypeNav({
  types,
  activeId,
  totalCount,
  disabled = false,
  onSelect,
}: DishTypeNavProps) {
  const items: Array<{ id: string | null; label: string }> = [
    { id: null, label: '全部' },
    ...types.map((type) => ({ id: type.id, label: type.name })),
  ];

  return (
    <nav aria-label="菜品类型" className="flex w-[84px] shrink-0 flex-col gap-1">
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id ?? 'all'}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            title={item.label}
            onClick={() => onSelect(item.id)}
            className={cn(
              'min-h-11 truncate rounded-lg px-2 text-xs transition-colors',
              active
                ? 'bg-brand-soft font-medium text-brand-ink'
                : 'text-ink-muted hover:bg-surface-soft hover:text-ink',
            )}
          >
            {item.label}
            {item.id === null ? ` (${totalCount})` : ''}
          </button>
        );
      })}
    </nav>
  );
}
