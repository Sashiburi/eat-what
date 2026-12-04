import { Modal } from 'antd';
import type { ReactNode } from 'react';

export interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  /** 说明影响的订单/对象与后果（H5-UI-UX-Design.md §5）。 */
  description?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** 危险操作（取消订单、删除图片、停用菜品）使用红色确认按钮。 */
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * 不可逆或有影响操作的统一二次确认弹窗（H5-UI-UX-Design.md §5）。
 * 弹窗打开后焦点由 antd Modal 管理（自动聚焦并支持 Escape 关闭）。
 */
export function ConfirmActionModal({
  open,
  title,
  description,
  confirmText = '确认',
  cancelText = '取消',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmActionModalProps) {
  return (
    <Modal
      open={open}
      title={title}
      onOk={onConfirm}
      onCancel={onCancel}
      okText={confirmText}
      cancelText={cancelText}
      confirmLoading={loading}
      okButtonProps={{ danger }}
      centered
    >
      {description ? <div className="text-sm text-ink-muted">{description}</div> : null}
    </Modal>
  );
}
