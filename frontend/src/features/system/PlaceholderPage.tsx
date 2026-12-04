import { EmptyState } from '@/components/shared/EmptyState';

export interface PlaceholderPageProps {
  title: string;
  /** 计划交付的阶段，与 frontend/plan.md 的阶段计划对应。 */
  phase: string;
}

/**
 * Phase 1 的路由占位页：保证导航可点通、激活态可验证，
 * 真实页面按 plan.md 阶段门禁逐步替换。
 */
export function PlaceholderPage({ title, phase }: PlaceholderPageProps) {
  return (
    <EmptyState
      title={`${title} · 尚未实现`}
      description={`该页面计划在 ${phase} 交付（见 frontend/plan.md 阶段计划）。`}
    />
  );
}
