import { App as AntdApp, Button, Card, Input, Segmented, Tag } from 'antd';
import { Plus, Star } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '@/api/client';
import { AppShell } from '@/components/layout/AppShell';
import { memberNavItems } from '@/components/layout/navigation';
import { ConfirmActionModal } from '@/components/shared/ConfirmActionModal';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { LockedBadge } from '@/components/shared/LockedBadge';
import { OrderStatusTag } from '@/components/shared/OrderStatusTag';
import { StickyActionBar } from '@/components/shared/StickyActionBar';
import { SystemStatusCard } from '@/features/system/SystemStatusCard';

/** 颜色 token 清单（与 src/styles/tailwind.css 的 @theme 保持同步）。 */
const colorTokens = [
  ['canvas', 'bg-canvas'],
  ['surface', 'bg-surface'],
  ['surface-soft', 'bg-surface-soft'],
  ['ink', 'bg-ink'],
  ['ink-muted', 'bg-ink-muted'],
  ['line', 'bg-line'],
  ['brand', 'bg-brand'],
  ['brand-soft', 'bg-brand-soft'],
  ['brand-ink', 'bg-brand-ink'],
  ['success', 'bg-success'],
  ['placed', 'bg-placed'],
  ['locked', 'bg-locked'],
  ['danger', 'bg-danger'],
] as const;

/**
 * Phase 1 组件画廊（/dev/gallery）：公共组件、token 与状态的视觉验收页。
 * 不属于产品页面，仅供开发期检查；不进入任何导航。
 */
export function GalleryPage() {
  const { message } = AntdApp.useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);

  return (
    <AppShell items={memberNavItems} title="组件画廊" subtitle="Phase 1 验收（/dev/gallery）">
      <div className="flex flex-col gap-6">
        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-muted">颜色 token</h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {colorTokens.map(([name, cls]) => (
              <div key={name} className="rounded-lg border border-line bg-surface p-2">
                <div className={`h-8 rounded ${cls}`} />
                <div className="mt-1 text-xs text-ink-muted">{name}</div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-muted">
            OrderStatusTag（状态 + 锁定 + 用餐结果）
          </h2>
          <div className="flex flex-wrap gap-2">
            <OrderStatusTag status="PENDING" locked={false} mealResult={null} />
            <OrderStatusTag status="PLACED" locked={false} mealResult={null} />
            <OrderStatusTag status="PLACED" locked mealResult={null} />
            <OrderStatusTag status="PLACED" locked mealResult="EATEN" />
            <OrderStatusTag status="PLACED" locked mealResult="UNEATEN" />
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-muted">LockedBadge</h2>
          <LockedBadge />
        </section>

        <section className="grid gap-3 lg:grid-cols-2">
          <EmptyState title="菜品池还没有添加菜品" description="可以提醒管理员添加" />
          <ErrorState
            error={
              new ApiError({
                status: 422,
                code: 'ORDER_LOCKED',
                message: '订单已锁定，不可修改',
                requestId: '01GALLERYEXAMPLE',
              })
            }
            onRetry={() => message.info('示例：触发重试')}
          />
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-muted">Ant Design + Tailwind</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="primary" icon={<Plus size={16} />}>
              主按钮
            </Button>
            <Button icon={<Star size={16} />}>次按钮</Button>
            <Button type="primary" danger>
              危险操作
            </Button>
            <Segmented options={['早餐', '午餐', '晚餐']} defaultValue="午餐" />
            <Tag color="processing">标签</Tag>
          </div>
          <Input className="mt-3" placeholder="输入框（16px，避免 iOS 自动放大）" />
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-muted">确认弹窗与全局消息</h2>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setModalOpen(true)}>打开确认弹窗</Button>
            <Button onClick={() => message.success('示例：操作成功')}>成功 toast</Button>
            <Button onClick={() => message.info('示例：已复制邀请码')}>信息提示</Button>
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-muted">后端连通探测</h2>
          <SystemStatusCard />
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-muted">StickyActionBar</h2>
          <Card size="small">
            <p className="text-sm text-ink-muted">向下滚动查看吸附效果（始终位于底部导航之上）。</p>
            <div className="h-40" />
            <StickyActionBar hint="已选 2 道菜">
              <Button>取消</Button>
              <Button type="primary">确认点菜</Button>
            </StickyActionBar>
          </Card>
        </section>
      </div>

      <ConfirmActionModal
        open={modalOpen}
        title="确认取消订单？"
        description="取消后该餐次将回到「待点餐」，需要重新点菜。"
        confirmText="确认取消"
        danger
        loading={modalLoading}
        onConfirm={() => {
          setModalLoading(true);
          window.setTimeout(() => {
            setModalLoading(false);
            setModalOpen(false);
            message.success('示例：订单已取消');
          }, 600);
        }}
        onCancel={() => setModalOpen(false)}
      />
    </AppShell>
  );
}
