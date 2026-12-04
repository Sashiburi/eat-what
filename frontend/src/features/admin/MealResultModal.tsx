import { Alert, Button, Input, Modal, Radio } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { errorMessage } from '@/api/errorMessages';
import type { MealResultInput } from '@/api/types';
import { MEAL_LABEL } from '@/components/shared/meal';

export interface MealResultTarget {
  orderId: string;
  orderDate: string;
  mealType: 'breakfast' | 'lunch' | 'dinner';
  memberNickname?: string;
}

export interface MealResultModalProps {
  open: boolean;
  target: MealResultTarget | null;
  submitting: boolean;
  error?: unknown;
  onCancel: () => void;
  onConfirm: (input: MealResultInput) => void;
}

/**
 * 用餐结果标记（plan.md Phase 6）：
 * 二选一 + 选填说明，二次确认；服务端不允许重复标记（422 MEAL_RESULT_ALREADY_SET）。
 */
export function MealResultModal({
  open,
  target,
  submitting,
  error,
  onCancel,
  onConfirm,
}: MealResultModalProps) {
  const [result, setResult] = useState<'EATEN' | 'UNEATEN'>('EATEN');
  const [note, setNote] = useState('');

  const handleConfirm = () => {
    const trimmed = note.trim();
    onConfirm(trimmed ? { result, note: trimmed } : { result });
  };

  return (
    <Modal
      open={open}
      title="记录用餐结果"
      centered
      confirmLoading={submitting}
      onCancel={onCancel}
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-ink-muted">记录后不可重复标记</span>
          <div className="flex gap-2">
            <Button onClick={onCancel}>取消</Button>
            <Button type="primary" loading={submitting} onClick={handleConfirm}>
              确认记录
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        {target ? (
          <p className="text-ink-muted">
            {target.memberNickname ? `${target.memberNickname} · ` : ''}
            {dayjs(target.orderDate).format('M 月 D 日')} · {MEAL_LABEL[target.mealType]}
          </p>
        ) : null}

        <div>
          <p className="mb-2 text-ink-muted">本餐结果</p>
          <Radio.Group
            value={result}
            onChange={(event) => setResult(event.target.value as 'EATEN' | 'UNEATEN')}
            options={[
              { value: 'EATEN', label: '已用餐' },
              { value: 'UNEATEN', label: '未用餐' },
            ]}
            optionType="button"
            buttonStyle="solid"
          />
        </div>

        <label className="flex flex-col gap-2">
          <span className="text-ink-muted">说明（选填，1-200 字）</span>
          <Input.TextArea
            value={note}
            maxLength={200}
            showCount
            autoSize={{ minRows: 2, maxRows: 3 }}
            placeholder="例如：临时加班没吃"
            aria-label="用餐结果说明"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        {error ? <Alert type="error" showIcon message={errorMessage(error)} /> : null}
      </div>
    </Modal>
  );
}
