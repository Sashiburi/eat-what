import { App as AntdApp, Drawer } from 'antd';
import { useState } from 'react';
import { errorMessage } from '@/api/errorMessages';
import type { Dish, Order } from '@/api/types';
import { EmptyState } from '@/components/shared/EmptyState';
import { MEAL_LABEL } from '@/components/shared/meal';
import { useDishPool, useDishTypes } from '@/features/dishes/api';
import { DishPoolList } from '@/features/dishes/DishPoolList';
import { DishTypeNav } from '@/features/dishes/DishTypeNav';
import { useAddOrderItem } from './api';

export interface AddDishDrawerProps {
  open: boolean;
  familyId: string;
  order: Order;
  onClose: () => void;
}

/**
 * 加菜抽屉（家庭共享菜单）：浏览固定菜品池，点一下即加入当前订单。
 * 走增量接口 POST /orders/:id/items —— 不需要 version，家人同时加菜不会互相覆盖。
 */
export function AddDishDrawer({ open, familyId, order, onClose }: AddDishDrawerProps) {
  const { message } = AntdApp.useApp();
  const [typeId, setTypeId] = useState<string | null>(null);

  const typesQuery = useDishTypes(familyId, order.mealType, open);
  const poolQuery = useDishPool(
    familyId,
    { mealType: order.mealType, dishTypeId: typeId ?? undefined },
    open,
  );
  const addItem = useAddOrderItem(familyId, order.id);

  const dishes: Dish[] = poolQuery.data?.items ?? [];
  const inMenuIds = order.items
    .map((item) => item.dishId)
    .filter((id): id is string => Boolean(id));

  const handleAdd = (dishId: string) => {
    const dish = dishes.find((item) => item.id === dishId);
    addItem.mutate(
      { dishId, quantity: 1, selectedOptionIds: [] },
      {
        onSuccess: () => message.success(`已加入「${dish?.name ?? '菜品'}」`),
        onError: (error) => message.error(errorMessage(error)),
      },
    );
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="bottom"
      height="85%"
      title={`加菜 · ${MEAL_LABEL[order.mealType]}`}
      styles={{ body: { display: 'flex', flexDirection: 'column', padding: 12, minHeight: 0 } }}
    >
      <p className="mb-2 shrink-0 text-xs text-ink-muted">
        点一下即可加入这份共享菜单，家人刷新后就能看到；已在菜单里的菜再加一份会累加数量。
      </p>

      {poolQuery.isPending ? (
        <p className="p-4 text-center text-sm text-ink-muted">正在加载菜品池…</p>
      ) : poolQuery.isError ? (
        <EmptyState title="菜品池加载失败" description={errorMessage(poolQuery.error)} />
      ) : dishes.length === 0 ? (
        <EmptyState title="该餐次还没有可选的菜" description="可以请管理员在「菜品池」里添加。" />
      ) : (
        <div className="flex min-h-0 flex-1 gap-2">
          <DishTypeNav
            types={typesQuery.data ?? []}
            activeId={typeId}
            totalCount={dishes.length}
            disabled={addItem.isPending}
            onSelect={setTypeId}
          />
          <div className="min-w-0 flex-1 overflow-y-auto">
            <DishPoolList
              dishes={dishes}
              selectedIds={inMenuIds}
              disabled={addItem.isPending}
              onToggle={handleAdd}
            />
          </div>
        </div>
      )}
    </Drawer>
  );
}
