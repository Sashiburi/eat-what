import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, App as AntdApp, Button, Card, Form, Input } from 'antd';
import { KeyRound, LogIn } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, isApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { JoinResult } from '@/api/types';
import { useSession } from './session';

interface LoginFormValues {
  username: string;
  password: string;
}

interface InitFormValues extends LoginFormValues {
  setupToken: string;
  nickname: string;
}

/**
 * 管理员入口（由 AdminGate 在未登录时渲染在 `/admin`）：
 * - **初始化管理员账号**（管理员还没有用户名密码）：初始化令牌 + 昵称 + 用户名 + 密码；
 * - **登录**：用户名 + 密码；会话保存在服务端，不绑定设备，多设备可各自登录；
 * - 忘记密码时可手动切到初始化表单，用 `SETUP_TOKEN` 重设（重设后旧会话立即失效）。
 */
export function AdminEntryPage() {
  const session = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const [modeOverride, setModeOverride] = useState<'login' | 'init' | null>(null);

  const needsInit = session.status?.adminCredentialsRequired === true;
  const mode = modeOverride ?? (needsInit ? 'init' : 'login');

  const invalidateSession = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.me() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.systemStatus() });
  };

  const loginMutation = useMutation({
    mutationFn: (values: LoginFormValues) =>
      api.post<JoinResult>('/auth/login', {
        username: values.username.trim(),
        password: values.password,
      }),
    onSuccess: async () => {
      await invalidateSession();
      message.success('已登录管理端');
      navigate('/admin', { replace: true });
    },
  });

  const initMutation = useMutation({
    mutationFn: (values: InitFormValues) =>
      api.post<JoinResult>(
        '/auth/admin/credentials',
        {
          username: values.username.trim(),
          password: values.password,
          nickname: values.nickname.trim(),
        },
        { headers: { 'X-Setup-Token': values.setupToken.trim() } },
      ),
    onSuccess: async () => {
      await invalidateSession();
      message.success('管理员账号已设置');
      navigate('/admin', { replace: true });
    },
  });

  const activeError = mode === 'init' ? initMutation.error : loginMutation.error;
  const errorMessage = (() => {
    if (!activeError) return null;
    if (isApiError(activeError, 'RATE_LIMITED')) return '尝试次数过多，请 1 分钟后再试';
    if (isApiError(activeError, 'UNAUTHENTICATED')) {
      return mode === 'init'
        ? '初始化令牌无效（请核对服务器 .env 中的 SETUP_TOKEN）'
        : '用户名或密码不正确';
    }
    if (isApiError(activeError, 'USERNAME_TAKEN')) return '该用户名已被占用，请换一个';
    if (isApiError(activeError)) return activeError.message;
    return '网络异常，请稍后重试';
  })();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center gap-4 p-4">
      <header className="text-center">
        <h1 className="text-xl font-semibold">
          {mode === 'init' ? '初始化管理员账号' : '管理员登录'}
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          {mode === 'init'
            ? '填写初始化令牌与账号信息，完成后即可登录'
            : '用户名 + 密码，可在任意设备登录'}
        </p>
      </header>

      <Card>
        {errorMessage ? (
          <Alert className="mb-3" type="error" showIcon message={errorMessage} />
        ) : null}

        {mode === 'init' ? (
          <Form
            layout="vertical"
            requiredMark={false}
            onFinish={(values: InitFormValues) => initMutation.mutate(values)}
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
              name="nickname"
              label="昵称"
              extra="家庭成员看到的称呼，1-20 字"
              rules={[{ required: true, min: 1, max: 20, message: '昵称 1-20 字' }]}
            >
              <Input size="large" placeholder="例如：大聪明他爹" maxLength={20} />
            </Form.Item>
            <Form.Item
              name="username"
              label="用户名"
              extra="3-32 位字母、数字或 _ . - @"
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
              loading={initMutation.isPending}
              icon={<KeyRound size={16} />}
            >
              完成初始化并登录
            </Button>
            {needsInit ? null : (
              <Button type="link" block className="mt-2" onClick={() => setModeOverride('login')}>
                返回登录
              </Button>
            )}
          </Form>
        ) : (
          <Form
            layout="vertical"
            requiredMark={false}
            onFinish={(values: LoginFormValues) => loginMutation.mutate(values)}
          >
            <Form.Item
              name="username"
              label="用户名"
              rules={[{ required: true, message: '请输入用户名' }]}
            >
              <Input size="large" placeholder="用户名" autoComplete="username" />
            </Form.Item>
            <Form.Item
              name="password"
              label="密码"
              rules={[{ required: true, message: '请输入密码' }]}
            >
              <Input.Password size="large" placeholder="密码" autoComplete="current-password" />
            </Form.Item>
            <Button
              type="primary"
              size="large"
              htmlType="submit"
              block
              loading={loginMutation.isPending}
              icon={<LogIn size={16} />}
            >
              登录
            </Button>
            <Button type="link" block className="mt-2" onClick={() => setModeOverride('init')}>
              忘记密码 / 首次设置？
            </Button>
          </Form>
        )}
      </Card>
    </main>
  );
}
