import { Alert, Button, Input, Modal } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { errorMessage } from '@/api/errorMessages';
import type { Order } from '@/api/types';
import { MEAL_LABEL } from '@/components/shared/meal';

/** 取消原因快捷项（spec.md §8.5）。 */
const REASON_PRESETS = ['临时有事', '想换点别的', '今天在外面吃'];

export interface CancelOrderModalProps {
  open: boolean;
  order: Order;
  submitting: boolean;
  error?: unknown;
  /** 管理员代取消他人订单：原因必填（对应后端 orderCancelSchema 的校验） */
  reasonRequired?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

/** 取消订单二次确认（spec.md §8.5）：原因选填，代取消时必填；取消后需重新点菜。 */
export function CancelOrderModal({
  open,
  order,
  submitting,
  error,
  reasonRequired = false,
  onCancel,
  onConfirm,
}: CancelOrderModalProps) {
  const [reason, setReason] = useState('');
  const blocked = reasonRequired && reason.trim().length === 0;

  return (
    <Modal
      open={open}
      title={reasonRequired ? '代取消订单' : '取消订单'}
      okText="确认取消"
      cancelText="再想想"
      okButtonProps={{ danger: true, disabled: blocked }}
      confirmLoading={submitting}
      onOk={() => onConfirm(reason.trim())}
      onCancel={onCancel}
      centered
    >
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-ink-muted">
          将取消 {dayjs(order.orderDate).format('M 月 D 日')} · {MEAL_LABEL[order.mealType]}（
          {order.memberNickname}）的订单，取消后需要重新点菜。
        </p>

        <div>
          <p className="mb-2 text-ink-muted">
            {reasonRequired ? '取消原因（代取消必填）' : '快捷原因（选填）'}
          </p>
          <div className="flex flex-wrap gap-2">
            {REASON_PRESETS.map((preset) => (
              <Button key={preset} size="small" onClick={() => setReason(preset)}>
                {preset}
              </Button>
            ))}
          </div>
        </div>

        <Input.TextArea
          value={reason}
          maxLength={200}
          showCount
          autoSize={{ minRows: 2, maxRows: 3 }}
          placeholder={reasonRequired ? '请说明代取消原因（会记录在订单动态里）' : '也可以自己写原因'}
          aria-label="取消原因"
          onChange={(event) => setReason(event.target.value)}
        />

        {error ? <Alert type="error" showIcon message={errorMessage(error)} /> : null}
      </div>
    </Modal>
  );
}
