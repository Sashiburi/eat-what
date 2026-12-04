import { App as AntdApp, Button } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ApiError, createIdempotencyKey, isApiError } from '@/api/client';
import { errorMessage } from '@/api/errorMessages';
import { queryKeys } from '@/api/queryKeys';
import type { MealType } from '@/api/types';
import { DateStrip } from '@/components/shared/DateStrip';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { LockedBadge } from '@/components/shared/LockedBadge';
import { MEAL_LABEL } from '@/components/shared/meal';
import { MealSegmented } from '@/components/shared/MealSegmented';
import { StickyActionBar } from '@/components/shared/StickyActionBar';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { useDashboard } from '@/features/dashboard/api';
import { useDishPool, useDishTypes } from '@/features/dishes/api';
import { DishPoolList } from '@/features/dishes/DishPoolList';
import { DishTypeNav } from '@/features/dishes/DishTypeNav';
import { useCreateOrder, useOrders, useOrder, useUpdateOrder } from '@/features/orders/api';
import { usePreferences } from '@/features/profile/api';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmDrawer, type ConfirmDraftLine } from './ConfirmDrawer';
import { draftKey, useDraft, useDraftStore } from './draftStore';
import { useDateOptions } from './useDateOptions';

const MEAL_VALUES: MealType[] = ['breakfast', 'lunch', 'dinner'];

function parseMeal(value: string | null): MealType {
  return MEAL_VALUES.includes(value as MealType) ? (value as MealType) : 'lunch';
}

/**
 * 点菜页（spec.md §8.3 / §8.4）：
 * - 筛选状态保存在 URL（date/meal/type/orderId），返回时自动恢复；
 * - 草稿按 familyId|orderDate|mealType 隔离并持久化；
 * - 带 orderId 时为「修改订单」：用订单明细预填草稿，提交走 PATCH + version；
 * - 锁定餐次只读：隐藏确认入口、禁用选择。
 */
export function MenuPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { member } = useSession();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const familyId = member?.familyId ?? '';
  const dateOptions = useDateOptions();

  const orderDate = searchParams.get('date') ?? dateOptions[0]?.date ?? '';
  const mealType = parseMeal(searchParams.get('meal'));
  const dishTypeId = searchParams.get('type');
  const orderId = searchParams.get('orderId');
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 同一提交意图复用同一幂等键；成功或放弃后重新生成（spec.md SDD-0.5 #6）
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey());

  const updateParams = (patch: Record<string, string | null>) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  const dashboardQuery = useDashboard(familyId, orderDate);
  const mealStatus = dashboardQuery.data?.meals.find((meal) => meal.mealType === mealType);

  const dishTypesQuery = useDishTypes(familyId, mealType);
  const dishesQuery = useDishPool(familyId, { mealType, dishTypeId: dishTypeId ?? undefined });
  // 抽屉打开时才取完整列表，用于解析已选菜品（避免类型筛选后清单缺项）
  const allDishesQuery = useDishPool(familyId, { mealType }, confirmOpen);

  const key = draftKey(familyId, orderDate, mealType);
  const draft = useDraft(key);
  const hasDraft = useDraftStore((state) => Boolean(state.drafts[key]));
  const toggleDish = useDraftStore((state) => state.toggleDish);
  const removeDish = useDraftStore((state) => state.removeDish);
  const setQuantity = useDraftStore((state) => state.setQuantity);
  const toggleOption = useDraftStore((state) => state.toggleOption);
  const setNote = useDraftStore((state) => state.setNote);
  const replaceItems = useDraftStore((state) => state.replaceItems);
  const clearDraft = useDraftStore((state) => state.clearDraft);

  const editOrderQuery = useOrder(familyId, orderId ?? '');
  const editOrder = orderId ? editOrderQuery.data : undefined;
  const isLocked = (mealStatus?.isLocked ?? false) || Boolean(editOrder?.locked);
  const editBlocked = Boolean(editOrder) && editOrder?.status !== 'PLACED';
  /** 家庭共享菜单：该日期 + 餐次已有订单时提示「加入维护」，避免白填一遍再撞 409 */
  const existingOrderQuery = useOrders(
    familyId,
    { date: orderDate, mealType, status: 'PLACED' },
    Boolean(orderDate) && !orderId,
  );
  const existingOrder = existingOrderQuery.data?.items[0];

  const preferencesQuery = usePreferences(familyId);
  const createOrder = useCreateOrder(familyId);
  const updateOrder = useUpdateOrder(familyId, orderId ?? '');

  // 修改订单入口：草稿不存在时用订单明细预填（不覆盖用户已有编辑）
  useEffect(() => {
    if (!orderId || !editOrder || hasDraft) return;
    const items = editOrder.items
      .filter((item) => item.dishId)
      .map((item) => ({
        dishId: item.dishId as string,
        quantity: item.quantity,
        selectedOptionIds: item.selectedOptions.map((option) => option.id),
      }));
    replaceItems(key, items);
    if (editOrder.note) setNote(key, editOrder.note);
  }, [orderId, editOrder, hasDraft, key, replaceItems, setNote]);

  const selectedIds = useMemo(() => draft.items.map((item) => item.dishId), [draft.items]);

  const lines = useMemo<ConfirmDraftLine[]>(() => {
    const source = allDishesQuery.data?.items ?? dishesQuery.data?.items ?? [];
    return draft.items
      .map((item) => {
        const dish = source.find((candidate) => candidate.id === item.dishId);
        return dish
          ? { dish, quantity: item.quantity, selectedOptionIds: item.selectedOptionIds }
          : null;
      })
      .filter((line): line is ConfirmDraftLine => line !== null);
  }, [allDishesQuery.data, dishesQuery.data, draft.items]);

  if (!orderDate || dashboardQuery.isPending || dishesQuery.isPending) {
    return <SplashScreen hint="正在加载菜品池…" />;
  }

  if (dashboardQuery.isError || dishesQuery.isError) {
    return (
      <ErrorState
        title="菜品池加载失败"
        error={dashboardQuery.error ?? dishesQuery.error}
        onRetry={() => {
          void dashboardQuery.refetch();
          void dishesQuery.refetch();
        }}
      />
    );
  }

  const dishes = dishesQuery.data.items;
  const dishTypes = dishTypesQuery.data ?? [];
  const totalCount = mealStatus?.availableDishCount ?? dishes.length;
  const selectedCount = draft.items.length;
  const isEdit = Boolean(editOrder);
  const submitting = createOrder.isPending || updateOrder.isPending;
  const submitError = createOrder.isError
    ? createOrder.error
    : updateOrder.isError
      ? updateOrder.error
      : undefined;

  const handleSubmitted = (id: string) => {
    clearDraft(key);
    setIdempotencyKey(createIdempotencyKey());
    setConfirmOpen(false);
    navigate(`/orders/${id}`);
  };

  const handleSubmitError = (error: unknown) => {
    // 冲突/锁定类错误：刷新最新基线，保留用户输入（spec.md SDD-0.5）
    if (
      isApiError(error, 'ORDER_VERSION_CONFLICT') ||
      isApiError(error, 'ORDER_LOCKED') ||
      isApiError(error, 'ORDER_ALREADY_EXISTS')
    ) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.order(familyId, orderId ?? '') });
      void dashboardQuery.refetch();
    }
    if (!(error instanceof ApiError)) message.error(errorMessage(error));
  };

  const handleSubmit = () => {
    const items = draft.items.map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      selectedOptionIds: item.selectedOptionIds,
    }));
    if (items.length === 0) return;

    if (isEdit && editOrder) {
      updateOrder.mutate(
        {
          date: orderDate,
          mealType,
          note: draft.note,
          items,
          version: editOrder.version,
        },
        {
          onSuccess: (order) => {
            message.success('订单已更新');
            handleSubmitted(order.id);
          },
          onError: handleSubmitError,
        },
      );
      return;
    }

    createOrder.mutate(
      {
        input: {
          date: orderDate,
          mealType,
          note: draft.note,
          items,
        },
        idempotencyKey,
      },
      {
        onSuccess: (order) => {
          message.success('点菜成功');
          handleSubmitted(order.id);
        },
        onError: handleSubmitError,
      },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <DateStrip
        options={dateOptions}
        value={orderDate}
        onChange={(date) => updateParams({ date, orderId: null })}
      />
      <MealSegmented value={mealType} onChange={(meal) => updateParams({ meal, type: null })} />

      {isLocked ? <LockedBadge note="该餐次订单日已过，不可再点菜或修改" /> : null}

      {existingOrder ? (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-soft p-3 text-sm">
          <span className="min-w-0 flex-1">
            这一餐全家已经有一份菜单（{existingOrder.memberNickname} 提交
            {existingOrder.itemCount > 0 ? ` · ${existingOrder.itemCount} 道菜` : ''}
            ），加入一起维护就不用重选一遍。
          </span>
          <Button
            size="small"
            type="primary"
            onClick={() => updateParams({ orderId: existingOrder.id })}
          >
            加入维护
          </Button>
        </p>
      ) : null}

      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">
            {isEdit ? '共享菜单 · ' : ''}
            {MEAL_LABEL[mealType]}菜品
          </h2>
          <p className="mt-1 text-xs text-ink-muted">固定菜品池 · 按类型快速筛选</p>
        </div>
        <span className="shrink-0 text-xs text-ink-muted">{dishes.length} 道</span>
      </div>

      <div className="flex gap-2">
        <DishTypeNav
          types={dishTypes}
          activeId={dishTypeId}
          totalCount={totalCount}
          disabled={dishTypesQuery.isPending}
          onSelect={(id) => updateParams({ type: id })}
        />

        {dishes.length === 0 ? (
          <EmptyState
            className="min-w-0 flex-1"
            title={dishTypeId ? '该类型暂无可选菜品' : '当前餐次暂无可选菜品'}
            description={
              dishTypeId
                ? '可以切换到「全部」查看其他菜品。'
                : '可以提醒管理员在菜品池中添加菜品。'
            }
            action={
              dishTypeId ? (
                <Button size="small" onClick={() => updateParams({ type: null })}>
                  查看全部
                </Button>
              ) : undefined
            }
          />
        ) : (
          <DishPoolList
            dishes={dishes}
            selectedIds={selectedIds}
            disabled={isLocked}
            onToggle={(dishId) => toggleDish(key, dishId)}
          />
        )}
      </div>

      <StickyActionBar
        hint={
          isLocked
            ? '该餐次已锁定'
            : selectedCount > 0
              ? `已选 ${selectedCount} 道菜`
              : '至少选 1 道菜'
        }
      >
        {isLocked ? (
          <Button disabled>已锁定，不可点菜</Button>
        ) : (
          <Button
            type="primary"
            disabled={selectedCount === 0}
            onClick={() => setConfirmOpen(true)}
          >
            {isEdit ? '保存修改' : '确认点菜'}
          </Button>
        )}
      </StickyActionBar>

      <ConfirmDrawer
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        orderDate={orderDate}
        mealType={mealType}
        lines={lines}
        note={draft.note}
        notePresets={preferencesQuery.data?.commonNotes ?? []}
        mode={isEdit ? 'edit' : 'create'}
        isLocked={isLocked}
        blocked={editBlocked}
        submitting={submitting}
        error={submitError}
        onNoteChange={(note) => setNote(key, note)}
        onQuantityChange={(dishId, quantity) => setQuantity(key, dishId, quantity)}
        onToggleOption={(dishId, optionId) => toggleOption(key, dishId, optionId)}
        onRemoveDish={(dishId) => removeDish(key, dishId)}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
