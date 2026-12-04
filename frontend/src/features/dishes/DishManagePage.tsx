import { App as AntdApp, Button, Input, Segmented } from 'antd';
import { Plus, Star, UtensilsCrossed } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/api/errorMessages';
import type { Dish } from '@/api/types';
import { ConfirmActionModal } from '@/components/shared/ConfirmActionModal';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { MEAL_LABEL } from '@/components/shared/meal';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { useManagedDishes } from '@/features/dishes/api';
import { DishFormDrawer } from '@/features/dishes/DishFormDrawer';
import {
  useAllDishTypes,
  useDuplicateDish,
  useToggleDishStatus,
} from '@/features/manage/api';

type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

/**
 * 菜品管理（spec.md §9.7 / plan.md Phase 5）：
 * 列表含停用菜品（includeInactive）、关键字与状态筛选、新增/编辑/复制/启停。
 * 每个写操作都携带 version，409 时保留表单输入并刷新基线。
 */
export function DishManagePage() {
  const { member } = useSession();
  const { message } = AntdApp.useApp();
  const familyId = member?.familyId ?? '';

  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [form, setForm] = useState<{ open: boolean; dish: Dish | null }>({ open: false, dish: null });
  const [pendingToggle, setPendingToggle] = useState<Dish | null>(null);

  const dishesQuery = useManagedDishes(familyId, {
    keyword: keyword.trim() || undefined,
  });
  const dishTypesQuery = useAllDishTypes(familyId, true);
  const duplicateDish = useDuplicateDish(familyId);
  const toggleStatus = useToggleDishStatus(familyId);

  if (dishesQuery.isPending || dishTypesQuery.isPending) {
    return <SplashScreen hint="正在加载菜品池…" />;
  }

  if (dishesQuery.isError || dishTypesQuery.isError) {
    return (
      <ErrorState
        title="菜品池加载失败"
        error={dishesQuery.error ?? dishTypesQuery.error}
        onRetry={() => {
          void dishesQuery.refetch();
          void dishTypesQuery.refetch();
        }}
      />
    );
  }

  const dishes = dishesQuery.data.items;
  const list =
    statusFilter === 'ALL' ? dishes : dishes.filter((dish) => dish.status === statusFilter);

  const handleDuplicate = (dish: Dish) => {
    duplicateDish.mutate(dish.id, {
      onSuccess: (created) => message.success(`已复制为「${created.name}」`),
      onError: (error) => message.error(errorMessage(error)),
    });
  };

  const handleToggle = () => {
    if (!pendingToggle) return;
    const target = pendingToggle;
    toggleStatus.mutate(
      { dishId: target.id, version: target.version, status: target.status },
      {
        onSuccess: () => {
          setPendingToggle(null);
          message.success(target.status === 'ACTIVE' ? '菜品已停用' : '菜品已恢复');
        },
        onError: (error) => {
          setPendingToggle(null);
          message.error(errorMessage(error));
          void dishesQuery.refetch();
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 min-[420px]:flex-row min-[420px]:items-center">
        <Input.Search
          className="min-w-0 flex-1"
          value={keyword}
          allowClear
          placeholder="搜索菜品名称"
          aria-label="搜索菜品名称"
          onChange={(event) => setKeyword(event.target.value)}
        />
        <Segmented
          value={statusFilter}
          onChange={(value) => setStatusFilter(value as StatusFilter)}
          options={[
            { value: 'ALL', label: '全部' },
            { value: 'ACTIVE', label: '启用中' },
            { value: 'INACTIVE', label: '已停用' },
          ]}
        />
      </div>

      <Button
        type="primary"
        icon={<Plus size={16} />}
        onClick={() => setForm({ open: true, dish: null })}
      >
        新建菜品
      </Button>

      {list.length === 0 ? (
        <EmptyState
          title={keyword ? '没有匹配的菜品' : '菜品池还是空的'}
          description={keyword ? '换个关键词试试。' : '先创建几道菜，家庭成员就能点菜了。'}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {list.map((dish) => (
            <article
              key={dish.id}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-3"
            >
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
                <p className="flex items-center gap-1 font-medium">
                  <span className="break-words">{dish.name}</span>
                  {dish.recommended ? (
                    <Star size={14} className="shrink-0 text-brand" aria-label="推荐菜品" />
                  ) : null}
                  {dish.status === 'INACTIVE' ? (
                    <span className="shrink-0 rounded bg-surface-soft px-1 text-xs text-ink-muted">
                      已停用
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  {(dish.dishTypes ?? []).map((type) => type.name).join('、') || '未分类'} ·{' '}
                  {dish.applicableMeals.map((meal) => MEAL_LABEL[meal]).join('/')}
                  {dish.prepMinutes != null ? ` · 约 ${dish.prepMinutes} 分钟` : ''}
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1">
                <Button size="small" onClick={() => setForm({ open: true, dish })}>
                  编辑
                </Button>
                <Button
                  size="small"
                  loading={duplicateDish.isPending}
                  onClick={() => handleDuplicate(dish)}
                >
                  复制
                </Button>
                <Button
                  size="small"
                  danger={dish.status === 'ACTIVE'}
                  onClick={() => setPendingToggle(dish)}
                >
                  {dish.status === 'ACTIVE' ? '停用' : '恢复'}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <DishFormDrawer
        open={form.open}
        familyId={familyId}
        dish={form.dish}
        dishTypes={dishTypesQuery.data}
        onClose={() => setForm({ open: false, dish: null })}
        onSubmitted={() => {
          setForm({ open: false, dish: null });
          void dishesQuery.refetch();
        }}
        onStaleConflict={() => {
          message.warning('菜品已被他人更新，已刷新最新数据，请重新提交');
          void dishesQuery.refetch();
        }}
      />

      <ConfirmActionModal
        open={pendingToggle !== null}
        title={pendingToggle?.status === 'ACTIVE' ? '停用这道菜？' : '恢复这道菜？'}
        description={
          pendingToggle?.status === 'ACTIVE'
            ? '停用后家庭成员不再能在新订单里选到它，历史订单快照不受影响。'
            : '恢复后家庭成员可以重新点这道菜。'
        }
        confirmText={pendingToggle?.status === 'ACTIVE' ? '停用' : '恢复'}
        danger={pendingToggle?.status === 'ACTIVE'}
        loading={toggleStatus.isPending}
        onConfirm={handleToggle}
        onCancel={() => setPendingToggle(null)}
      />
    </div>
  );
}
