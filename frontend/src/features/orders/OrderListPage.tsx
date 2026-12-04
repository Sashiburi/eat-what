import { Button, Segmented } from 'antd';
import { useNavigate, useSearchParams } from 'react-router';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import type { OrderSummary } from '@/api/types';
import { useOrders } from './api';
import { OrderCard } from './OrderCard';

type Scope = 'active' | 'history';

/**
 * 订单列表页（spec.md §8.5）：进行中 / 历史 两个视图。
 * - 进行中：状态为 PLACED 且订单日未过期；
 * - 历史：其余（含已取消与过期订单）。
 * 后端仅支持精确日期过滤，因此分组在客户端完成（家庭订单量小）。
 */
export function OrderListPage() {
  const { member, status } = useSession();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const familyId = member?.familyId ?? '';
  const serverDate = status?.serverDate ?? '';

  const scope: Scope = searchParams.get('scope') === 'history' ? 'history' : 'active';
  const ordersQuery = useOrders(familyId);

  const setScope = (next: Scope) => {
    setSearchParams(next === 'history' ? { scope: 'history' } : {}, { replace: true });
  };

  if (ordersQuery.isPending) {
    return <SplashScreen hint="正在加载订单…" />;
  }

  if (ordersQuery.isError) {
    return (
      <ErrorState
        title="订单加载失败"
        error={ordersQuery.error}
        onRetry={() => void ordersQuery.refetch()}
      />
    );
  }

  const isActive = (order: OrderSummary) =>
    order.status === 'PLACED' && (!serverDate || order.orderDate >= serverDate);
  const all = ordersQuery.data.items;
  const active = all.filter(isActive);
  const history = all.filter((order) => !isActive(order));
  const list = scope === 'active' ? active : history;

  return (
    <div className="flex flex-col gap-3">
      <Segmented
        block
        value={scope}
        onChange={(value) => setScope(value as Scope)}
        options={[
          { value: 'active', label: `进行中 (${active.length})` },
          { value: 'history', label: `历史 (${history.length})` },
        ]}
      />

      {list.length === 0 ? (
        <EmptyState
          title={scope === 'active' ? '暂无进行中的订单' : '还没有历史订单'}
          description={
            scope === 'active' ? '去「点菜」里选几道菜提交吧。' : '取消或过期的订单会出现在这里。'
          }
          action={
            scope === 'active' ? (
              <Button type="primary" size="small" onClick={() => navigate('/menu')}>
                去点菜
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-2">
          {list.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              onClick={() => navigate(`/orders/${order.id}`)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
