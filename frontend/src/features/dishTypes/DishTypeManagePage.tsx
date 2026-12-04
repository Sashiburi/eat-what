import { App as AntdApp, Button, Input, InputNumber } from 'antd';
import { Check, Pencil, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/api/errorMessages';
import type { DishType } from '@/api/types';
import { ConfirmActionModal } from '@/components/shared/ConfirmActionModal';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import {
  useAllDishTypes,
  useCreateDishType,
  useToggleDishTypeStatus,
  useUpdateDishType,
} from '@/features/manage/api';

/**
 * 菜品类型管理（spec.md §9.7 / plan.md Phase 5）：
 * 新建、重命名、排序（displayOrder）与启停；所有更新携带 version。
 */
export function DishTypeManagePage() {
  const { member } = useSession();
  const familyId = member?.familyId ?? '';

  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string; displayOrder: number } | null>(
    null,
  );
  const [pendingToggle, setPendingToggle] = useState<DishType | null>(null);

  const typesQuery = useAllDishTypes(familyId, true);

  if (typesQuery.isPending) {
    return <SplashScreen hint="正在加载菜品类型…" />;
  }

  if (typesQuery.isError) {
    return (
      <ErrorState
        title="菜品类型加载失败"
        error={typesQuery.error}
        onRetry={() => void typesQuery.refetch()}
      />
    );
  }

  const types = typesQuery.data;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Input
          value={newName}
          maxLength={20}
          placeholder="新建类型名称，例如：汤羹"
          aria-label="新建类型名称"
          onChange={(event) => setNewName(event.target.value)}
        />
        <CreateTypeButton
          familyId={familyId}
          name={newName}
          onCreated={() => setNewName('')}
        />
      </div>

      {types.length === 0 ? (
        <EmptyState title="还没有菜品类型" description="先创建一个类型，例如「家常菜」「汤羹」。" />
      ) : (
        <div className="flex flex-col gap-2">
          {types.map((type) => {
            const isEditing = editing?.id === type.id;
            return (
              <article
                key={type.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-3"
              >
                {isEditing && editing ? (
                  <>
                    <Input
                      className="min-w-0 flex-1"
                      size="small"
                      value={editing.name}
                      maxLength={20}
                      aria-label={`类型名称 ${type.name}`}
                      onChange={(event) =>
                        setEditing({ ...editing, name: event.target.value })
                      }
                    />
                    <InputNumber
                      size="small"
                      min={0}
                      value={editing.displayOrder}
                      aria-label={`类型排序 ${type.name}`}
                      onChange={(value) =>
                        setEditing({ ...editing, displayOrder: value ?? 0 })
                      }
                    />
                    <RenameActions
                      familyId={familyId}
                      type={type}
                      draft={editing}
                      onDone={() => setEditing(null)}
                    />
                  </>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {type.name}
                        {type.status === 'INACTIVE' ? (
                          <span className="ml-2 rounded bg-surface-soft px-1 text-xs text-ink-muted">
                            已停用
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1 text-xs text-ink-muted">
                        排序 {type.displayOrder} · 关联 {type.availableDishCount ?? 0} 道菜
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="small"
                        icon={<Pencil size={14} />}
                        onClick={() =>
                          setEditing({
                            id: type.id,
                            name: type.name,
                            displayOrder: type.displayOrder,
                          })
                        }
                      >
                        编辑
                      </Button>
                      <Button
                        size="small"
                        danger={type.status === 'ACTIVE'}
                        onClick={() => setPendingToggle(type)}
                      >
                        {type.status === 'ACTIVE' ? '停用' : '恢复'}
                      </Button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ToggleTypeStatusModal
        familyId={familyId}
        type={pendingToggle}
        onClose={() => setPendingToggle(null)}
        onRefetch={() => void typesQuery.refetch()}
      />
    </div>
  );
}

/** 新建类型按钮（独立组件以便在提交后清理输入）。 */
function CreateTypeButton({
  familyId,
  name,
  onCreated,
}: {
  familyId: string;
  name: string;
  onCreated: () => void;
}) {
  const { message } = AntdApp.useApp();
  const createType = useCreateDishType(familyId);

  return (
    <Button
      type="primary"
      icon={<Plus size={16} />}
      loading={createType.isPending}
      disabled={name.trim().length === 0}
      onClick={() =>
        createType.mutate(
          { name: name.trim() },
          {
            onSuccess: (created) => {
              message.success(`已新建类型「${created.name}」`);
              onCreated();
            },
            onError: (error) => message.error(errorMessage(error)),
          },
        )
      }
    >
      新建
    </Button>
  );
}

/** 重命名/排序的保存与取消（携带 version 乐观锁）。 */
function RenameActions({
  familyId,
  type,
  draft,
  onDone,
}: {
  familyId: string;
  type: DishType;
  draft: { name: string; displayOrder: number };
  onDone: () => void;
}) {
  const { message } = AntdApp.useApp();
  const updateType = useUpdateDishType(familyId, type.id);

  const handleSave = () => {
    const name = draft.name.trim();
    if (name.length === 0) {
      message.warning('类型名称不能为空');
      return;
    }
    updateType.mutate(
      { name, displayOrder: draft.displayOrder, version: type.version },
      {
        onSuccess: () => {
          message.success('类型已更新');
          onDone();
        },
        onError: (error) => message.error(errorMessage(error)),
      },
    );
  };

  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button
        size="small"
        type="primary"
        icon={<Check size={14} />}
        loading={updateType.isPending}
        aria-label={`保存 ${type.name}`}
        onClick={handleSave}
      />
      <Button
        size="small"
        icon={<X size={14} />}
        aria-label={`取消 ${type.name}`}
        onClick={onDone}
      />
    </div>
  );
}

/** 类型启停确认（停用后成员的新订单不能再选该类型的菜）。 */
function ToggleTypeStatusModal({
  familyId,
  type,
  onClose,
  onRefetch,
}: {
  familyId: string;
  type: DishType | null;
  onClose: () => void;
  onRefetch: () => void;
}) {
  const { message } = AntdApp.useApp();
  const toggleStatus = useToggleDishTypeStatus(familyId);
  const deactivating = type?.status === 'ACTIVE';

  return (
    <ConfirmActionModal
      open={type !== null}
      title={deactivating ? `停用类型「${type?.name}」？` : `恢复类型「${type?.name}」？`}
      description={
        deactivating
          ? '停用后该类型不再出现在成员的类型导航里，类型下的菜品也不会被新订单选中。'
          : '恢复后成员可以重新按该类型筛选菜品。'
      }
      confirmText={deactivating ? '停用' : '恢复'}
      danger={deactivating}
      loading={toggleStatus.isPending}
      onConfirm={() => {
        if (!type) return;
        toggleStatus.mutate(
          { dishTypeId: type.id, version: type.version, status: type.status },
          {
            onSuccess: () => {
              onClose();
              message.success(deactivating ? '类型已停用' : '类型已恢复');
            },
            onError: (error) => {
              onClose();
              message.error(errorMessage(error));
              onRefetch();
            },
          },
        );
      }}
      onCancel={onClose}
    />
  );
}
