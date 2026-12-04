import { Check, Clock3, Plus, UtensilsCrossed } from 'lucide-react';
import type { Dish } from '@/api/types';
import { cn } from '@/utils/cn';

export interface DishCardProps {
  dish: Dish;
  selected: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

/**
 * 菜品卡片（点菜页右栏，spec.md §8.3）：
 * 图片（懒加载 + 占位）、名称、时长与标签、选择按钮；**不展示份量**。
 */
export function DishCard({ dish, selected, disabled = false, onToggle }: DishCardProps) {
  const tags = [...dish.tasteTags, ...dish.nutritionTags].slice(0, 3);

  return (
    <article className="flex min-h-[88px] items-center gap-3 border-b border-line p-3 last:border-b-0 hover:bg-surface-soft">
      <div className="flex h-14 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand-soft">
        {dish.imageUrl ? (
          <img
            src={dish.imageUrl}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <UtensilsCrossed size={22} className="text-brand-ink" aria-hidden="true" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="font-medium break-words">
          {dish.name}
          {dish.recommended ? <span className="ml-1 text-xs text-brand">推荐</span> : null}
        </p>
        <p className="mt-1 flex items-center gap-1 text-xs text-ink-muted">
          <Clock3 size={12} aria-hidden="true" />
          {dish.prepMinutes != null ? `约 ${dish.prepMinutes} 分钟` : '时长未设置'}
        </p>
        {tags.length > 0 ? (
          <p className="mt-1 flex flex-wrap gap-2 text-xs text-ink-muted">
            {tags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </p>
        ) : null}
      </div>

      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${selected ? '取消选择' : '选择'}${dish.name}`}
        disabled={disabled}
        onClick={onToggle}
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors',
          selected
            ? 'border-brand bg-brand text-white'
            : 'border-line text-ink-muted hover:border-brand hover:text-brand',
        )}
      >
        {selected ? <Check size={18} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
      </button>
    </article>
  );
}
