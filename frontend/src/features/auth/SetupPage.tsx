import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, App as AntdApp, Button, Card, Form, Input } from 'antd';
import { CircleCheck, Copy, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api, isApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { SetupResult } from '@/api/types';
import { useSession } from './session';

interface SetupFormValues {
  setupToken: string;
  familyName: string;
  adminNickname: string;
  username: string;
  password: string;
}

/**
 * 管理员首次初始化（spec.md §5.1）：需要部署时写入服务器 .env 的 SETUP_TOKEN。
 * 成功后邀请码仅展示一次，必须先提示保存再进入管理端。
 */
export function SetupPage() {
  const session = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const [inviteCode, setInviteCode] = useState<string | null>(null);

  const setupMutation = useMutation({
    mutationFn: (values: SetupFormValues) =>
      api.post<SetupResult>(
        '/setup',
        {
          familyName: values.familyName.trim(),
          adminNickname: values.adminNickname.trim(),
          username: values.username.trim(),
          password: values.password,
        },
        { headers: { 'X-Setup-Token': values.setupToken.trim() } },
      ),
    onSuccess: async (result) => {
      setInviteCode(result.inviteCode);
      await queryClient.invalidateQueries({ queryKey: queryKeys.systemStatus() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.me() });
    },
  });

  // 邀请码展示优先于登录态跳转（初始化成功后会话已生效）
  if (inviteCode) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center gap-4 p-4">
        <Card>
          <div className="flex items-center gap-2 text-success">
            <CircleCheck size={20} aria-hidden="true" />
            <h1 className="text-lg font-semibold">家庭创建成功</h1>
          </div>
          <p className="mt-3 text-sm text-ink-muted">
            邀请码只显示这一次，请立即保存并分享给家庭成员：
          </p>
          <div className="my-3 rounded-lg border border-dashed border-brand bg-brand-soft px-4 py-3 text-center text-2xl font-semibold tracking-[0.3em] text-brand-ink">
            {inviteCode}
          </div>
          <div className="flex gap-2">
            <Button
              icon={<Copy size={16} />}
              onClick={() => {
                void navigator.clipboard.writeText(inviteCode);
                message.success('邀请码已复制');
              }}
            >
              复制邀请码
            </Button>
            <Button type="primary" onClick={() => navigate('/admin', { replace: true })}>
              进入管理端
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  if (session.phase === 'authenticated') {
    return <Navigate to="/admin" replace />;
  }

  const errorMessage = (() => {
    const error = setupMutation.error;
    if (!error) return null;
    if (isApiError(error, 'SYSTEM_ALREADY_INITIALIZED')) return '系统已初始化，请改用「管理员登录」';
    if (isApiError(error, 'UNAUTHENTICATED')) return '初始化令牌无效，请核对服务器 .env 中的 SETUP_TOKEN';
    if (isApiError(error)) return error.message;
    return '网络异常，请稍后重试';
  })();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center gap-4 p-4">
      <header className="text-center">
        <h1 className="text-xl font-semibold">首次初始化</h1>
        <p className="mt-1 text-sm text-ink-muted">创建家庭空间并成为管理员</p>
      </header>

      <Card>
        {errorMessage ? (
          <Alert className="mb-3" type="error" showIcon message={errorMessage} />
        ) : null}
        <Form
          layout="vertical"
          requiredMark={false}
          onFinish={(values: SetupFormValues) => setupMutation.mutate(values)}
        >
          <Form.Item
            name="setupToken"
            label="初始化令牌"
            extra="部署时写入服务器 .env 的 SETUP_TOKEN"
            rules={[{ required: true, message: '请输入初始化令牌' }]}
          >
            <Input.Password size="large" placeholder="SETUP_TOKEN" autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="familyName"
            label="家庭名称"
            rules={[{ required: true, min: 1, max: 30, message: '家庭名称 1-30 字' }]}
          >
            <Input size="large" placeholder="例如：喵屋" maxLength={30} />
          </Form.Item>
          <Form.Item
            name="adminNickname"
            label="管理员昵称"
            rules={[{ required: true, min: 1, max: 20, message: '昵称 1-20 字' }]}
          >
            <Input size="large" placeholder="你自己的昵称" maxLength={20} />
          </Form.Item>
          <Form.Item
            name="username"
            label="用户名"
            extra="3-32 位字母、数字或 _ . - @，用于登录管理端"
            rules={[{ required: true, min: 3, max: 32, message: '用户名 3-32 位' }]}
          >
            <Input size="large" placeholder="例如 zhangsan" autoComplete="username" />
          </Form.Item>
          <Form.Item
            name="password"
            label="密码"
            extra="8-64 位，需同时包含字母和数字"
            rules={[{ required: true, min: 8, max: 64, message: '密码 8-64 位' }]}
          >
            <Input.Password size="large" placeholder="设置登录密码" autoComplete="new-password" />
          </Form.Item>
          <Button
            type="primary"
            size="large"
            htmlType="submit"
            block
            loading={setupMutation.isPending}
            icon={<Sparkles size={16} />}
          >
            创建家庭
          </Button>
        </Form>
      </Card>
    </main>
  );
}
