import { useMutation } from '@tanstack/react-query';
import { App as AntdApp, Button, Card } from 'antd';
import { Bell, LogOut } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '@/api/client';
import { errorMessage } from '@/api/errorMessages';
import { ConfirmActionModal } from '@/components/shared/ConfirmActionModal';
import { TagListInput } from '@/components/shared/TagListInput';
import { clearSessionState, useSession } from '@/features/auth/session';
import { usePreferences, useUpdatePreferences } from './api';

/**
 * 「我的」页（spec.md §8.7）：
 * 账号信息、口味偏好与常用备注（用于点菜确认抽屉的快捷项）、提醒入口与退出登录。
 * 偏好只包含口味与备注，不涉及任何医疗/过敏信息（plan.md Phase 6 约束）。
 */
export function ProfilePage() {
  const session = useSession();
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const member = session.member;
  const familyId = member?.familyId ?? '';

  const preferencesQuery = usePreferences(familyId);
  const updatePreferences = useUpdatePreferences(familyId);
  const [tasteTags, setTasteTags] = useState<string[]>([]);
  const [commonNotes, setCommonNotes] = useState<string[]>([]);

  useEffect(() => {
    if (!preferencesQuery.data) return;
    // 服务端字段缺失时兜底为空数组（历史数据可能只存了 {}）
    setTasteTags(preferencesQuery.data.tasteTags ?? []);
    setCommonNotes(preferencesQuery.data.commonNotes ?? []);
  }, [preferencesQuery.data]);

  const dirty = preferencesQuery.data
    ? JSON.stringify(tasteTags) !== JSON.stringify(preferencesQuery.data.tasteTags) ||
      JSON.stringify(commonNotes) !== JSON.stringify(preferencesQuery.data.commonNotes)
    : false;

  const logoutMutation = useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    // 无论服务端是否成功撤销，都要清空本地会话状态（spec.md §11）
    onSettled: () => {
      clearSessionState();
      message.success('已退出登录');
      navigate('/join', { replace: true });
    },
  });

  return (
    <div className="flex flex-col gap-3">
      <Card size="small" title="账号">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-ink-muted">昵称</dt>
          <dd>{member?.nickname ?? '—'}</dd>
          <dt className="text-ink-muted">角色</dt>
          <dd>{member?.role === 'admin' ? '家庭管理员' : '家庭成员'}</dd>
          <dt className="text-ink-muted">菜单编辑权限</dt>
          <dd>{session.canEditMenu ? '已开启' : '未开启'}</dd>
        </dl>
      </Card>

      <Card size="small" title="我的偏好">
        <div className="flex flex-col gap-3">
          <p className="text-xs text-ink-muted">
            用于点菜时快速套用备注，保存在家庭内，不会作为医疗或过敏建议。
          </p>

          {preferencesQuery.isPending ? (
            <p className="text-sm text-ink-muted">正在加载偏好…</p>
          ) : preferencesQuery.isError ? (
            <p className="text-sm text-ink-muted">偏好加载失败，请稍后重试。</p>
          ) : (
            <>
              <TagListInput
                label="口味标签（≤20 项，每项 ≤20 字）"
                values={tasteTags}
                max={20}
                maxLength={20}
                placeholder="例如：清淡"
                onChange={setTasteTags}
              />
              <TagListInput
                label="常用备注（≤20 项，每项 ≤30 字）"
                values={commonNotes}
                max={20}
                maxLength={30}
                placeholder="例如：少油"
                onChange={setCommonNotes}
              />
              <Button
                type="primary"
                disabled={!dirty}
                loading={updatePreferences.isPending}
                onClick={() =>
                  updatePreferences.mutate(
                    { tasteTags, commonNotes },
                    {
                      onSuccess: () => message.success('偏好已保存'),
                      onError: (error) => message.error(errorMessage(error)),
                    },
                  )
                }
              >
                保存偏好
              </Button>
            </>
          )}
        </div>
      </Card>

      <Button icon={<Bell size={16} />} onClick={() => navigate('/notifications')}>
        站内提醒
      </Button>

      <Button danger icon={<LogOut size={16} />} onClick={() => setConfirmOpen(true)}>
        退出登录
      </Button>

      <ConfirmActionModal
        open={confirmOpen}
        title="确认退出登录？"
        description="退出后需要重新输入邀请码与昵称，未提交的点菜草稿会被清除。"
        confirmText="退出登录"
        danger
        loading={logoutMutation.isPending}
        onConfirm={() => logoutMutation.mutate()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
