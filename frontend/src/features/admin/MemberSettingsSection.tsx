import { App as AntdApp, Switch } from 'antd';
import { errorMessage } from '@/api/errorMessages';
import { EmptyState } from '@/components/shared/EmptyState';
import { useFamilyMembers, useUpdateMemberMenuEdit } from './api';

export interface MemberSettingsSectionProps {
  familyId: string;
  /** 当前登录成员（管理员自己恒定拥有全部权限） */
  currentMemberId: string;
}

/**
 * 成员管理（plan.md Phase 6）：展示成员与角色，管理员可授予/取消「菜单编辑权限」。
 * 权限变更携带 version；服务端仅允许管理员调用。
 */
export function MemberSettingsSection({ familyId, currentMemberId }: MemberSettingsSectionProps) {
  const { message } = AntdApp.useApp();
  const membersQuery = useFamilyMembers(familyId);
  const updateMenuEdit = useUpdateMemberMenuEdit(familyId);

  if (membersQuery.isPending) {
    return <p className="text-sm text-ink-muted">正在加载成员…</p>;
  }

  if (membersQuery.isError) {
    return <p className="text-sm text-ink-muted">成员加载失败，请稍后重试。</p>;
  }

  const members = membersQuery.data.items;
  if (members.length === 0) {
    return <EmptyState title="还没有其他成员" description="把邀请码发给家人，他们就能加入了。" />;
  }

  return (
    <div className="flex flex-col gap-2">
      {members.map((item) => {
        const isAdmin = item.role === 'admin';
        const isSelf = item.id === currentMemberId;
        return (
          <div
            key={item.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3"
          >
            <div className="min-w-0">
              <p className="font-medium">
                {item.nickname}
                {isSelf ? <span className="ml-1 text-xs text-ink-muted">（我）</span> : null}
                {!item.active ? (
                  <span className="ml-1 rounded bg-surface-soft px-1 text-xs text-ink-muted">
                    已停用
                  </span>
                ) : null}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                {isAdmin ? '管理员 · 拥有全部权限' : item.canEditMenu ? '成员 · 可维护菜品' : '成员'}
              </p>
            </div>

            {isAdmin ? (
              <span className="shrink-0 text-xs text-ink-muted">全部权限</span>
            ) : (
              <label className="flex shrink-0 items-center gap-2 text-xs text-ink-muted">
                菜单编辑
                <Switch
                  size="small"
                  checked={item.canEditMenu}
                  aria-label={`${item.nickname}的菜单编辑权限`}
                  loading={updateMenuEdit.isPending}
                  onChange={(checked) =>
                    updateMenuEdit.mutate(
                      { memberId: item.id, canEditMenu: checked, version: item.version },
                      {
                        onSuccess: () =>
                          message.success(
                            checked
                              ? `已允许「${item.nickname}」维护菜品`
                              : `已取消「${item.nickname}」的菜单编辑权限`,
                          ),
                        onError: (error) => {
                          message.error(errorMessage(error));
                          void membersQuery.refetch();
                        },
                      },
                    )
                  }
                />
              </label>
            )}
          </div>
        );
      })}
    </div>
  );
}
