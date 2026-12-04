import { Alert, Button, Drawer, Input, InputNumber } from 'antd';
import dayjs from 'dayjs';
import { Trash2 } from 'lucide-react';
import { errorMessage } from '@/api/errorMessages';
import type { Dish, MealType } from '@/api/types';
import { LockedBadge } from '@/components/shared/LockedBadge';
import { MEAL_LABEL } from '@/components/shared/meal';

/** 抽屉中的一行：菜品本体 + 草稿中的数量与已选选项。 */
export interface ConfirmDraftLine {
  dish: Dish;
  quantity: number;
  selectedOptionIds: string[];
}

export interface ConfirmDrawerProps {
  open: boolean;
  onClose: () => void;
  orderDate: string;
  mealType: MealType;
  /** 已选菜品（由调用方用完整菜品池解析，避免类型筛选后缺项） */
  lines: ConfirmDraftLine[];
  note: string;
  /** 常用备注快捷项（来自 /preferences） */
  notePresets: string[];
  /** create=首次点菜；edit=修改已有订单 */
  mode: 'create' | 'edit';
  isLocked: boolean;
  /** 编辑模式下订单已不可改（已取消/已锁定） */
  blocked?: boolean;
  /** 管理员代改他人订单：原因必填（对应后端 adminOverride.reason） */
  overrideRequired?: boolean;
  overrideReason?: string;
  onOverrideReasonChange?: (reason: string) => void;
  submitting: boolean;
  error?: unknown;
  onNoteChange: (note: string) => void;
  onQuantityChange: (dishId: string, quantity: number) => void;
  onToggleOption: (dishId: string, optionId: string) => void;
  onRemoveDish: (dishId: string) => void;
  onSubmit: () => void;
}

/**
 * 确认抽屉（spec.md §8.4）：
 * 逐道菜调整数量（1-5）与加减料选项、填写备注（快捷项来自偏好），
 * 提交前明确锁定规则；提交失败时保留全部输入并展示可读错误。
 */
export function ConfirmDrawer({
  open,
  onClose,
  orderDate,
  mealType,
  lines,
  note,
  notePresets,
  mode,
  isLocked,
  blocked = false,
  overrideRequired = false,
  overrideReason = '',
  onOverrideReasonChange,
  submitting,
  error,
  onNoteChange,
  onQuantityChange,
  onToggleOption,
  onRemoveDish,
  onSubmit,
}: ConfirmDrawerProps) {
  const disabled = isLocked || blocked;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="bottom"
      height="auto"
      title={mode === 'edit' ? '修改订单' : '确认点菜'}
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-ink-muted">
            {lines.length === 0 ? '至少选 1 道菜' : `已选 ${lines.length} 道`}
          </span>
          <Button
            type="primary"
            loading={submitting}
            disabled={lines.length === 0 || disabled || (overrideRequired && overrideReason.trim().length === 0)}
            onClick={onSubmit}
          >
            {mode === 'edit' ? '保存修改' : '确认点菜'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="text-sm">
          <span className="text-ink-muted">用餐时间：</span>
          {dayjs(orderDate).format('M 月 D 日')} · {MEAL_LABEL[mealType]}
        </div>

        {isLocked ? <LockedBadge /> : null}

        {blocked && !isLocked ? (
          <Alert type="warning" showIcon message="该订单已取消，不能修改；请重新点菜。" />
        ) : null}

        <div className="rounded-lg border border-line">
          {lines.length === 0 ? (
            <p className="p-3 text-sm text-ink-muted">还没有选择菜品</p>
          ) : (
            lines.map(({ dish, quantity, selectedOptionIds }) => (
              <div key={dish.id} className="border-b border-line p-3 last:border-b-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-medium">{dish.name}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    <InputNumber
                      size="small"
                      min={1}
                      max={5}
                      value={quantity}
                      disabled={disabled}
                      aria-label={`${dish.name}数量`}
                      onChange={(value) => onQuantityChange(dish.id, value ?? 1)}
                    />
                    <Button
                      size="small"
                      type="text"
                      disabled={disabled}
                      icon={<Trash2 size={16} />}
                      aria-label={`移除${dish.name}`}
                      onClick={() => onRemoveDish(dish.id)}
                    />
                  </div>
                </div>

                {dish.options.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {dish.options.map((option) => {
                      const active = selectedOptionIds.includes(option.id);
                      return (
                        <Button
                          key={option.id}
                          size="small"
                          type={active ? 'primary' : 'default'}
                          aria-pressed={active}
                          disabled={disabled}
                          onClick={() => onToggleOption(dish.id, option.id)}
                        >
                          {option.type === 'ADD' ? '+' : '-'}
                          {option.name}
                        </Button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>

        <label className="text-sm" htmlFor="order-draft-note">
          备注（选填，最多 100 字）
        </label>
        {notePresets.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {notePresets.map((preset) => (
              <Button
                key={preset}
                size="small"
                disabled={disabled}
                onClick={() => onNoteChange(preset)}
              >
                {preset}
              </Button>
            ))}
          </div>
        ) : null}
        <Input.TextArea
          id="order-draft-note"
          value={note}
          maxLength={100}
          showCount
          disabled={disabled}
          autoSize={{ minRows: 2, maxRows: 4 }}
          placeholder="例如：少油、不放香菜"
          onChange={(event) => onNoteChange(event.target.value)}
        />

        {overrideRequired ? (
          <label className="flex flex-col gap-2">
            <span className="text-sm text-ink-muted">代改原因（必填，1-200 字）</span>
            <Input.TextArea
              value={overrideReason}
              maxLength={200}
              showCount
              autoSize={{ minRows: 2, maxRows: 3 }}
              placeholder="例如：成员反馈口味不合适，代为调整"
              aria-label="代改原因"
              onChange={(event) => onOverrideReasonChange?.(event.target.value)}
            />
          </label>
        ) : null}

        <p className="text-xs text-ink-muted">
          订单日当天 24 点后自动锁定，锁定后不可修改或取消；用餐后由管理员记录用餐结果。
        </p>

        {error ? <Alert type="error" showIcon message={errorMessage(error)} /> : null}
      </div>
    </Drawer>
  );
}
