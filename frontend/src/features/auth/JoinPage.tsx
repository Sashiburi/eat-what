import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, App as AntdApp, Button, Card, Form, Input } from 'antd';
import { LogIn, Ticket } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { api, isApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { JoinResult } from '@/api/types';
import { useSession } from './session';

interface JoinFormValues {
  inviteCode: string;
  nickname: string;
}

/**
 * 加入家庭（spec.md §8.1 / PRD §2.2）：6 位邀请码 + 昵称。
 * 不展示角色选项、不保存邀请码；连续失败遵循 429 的等待提示。
 */
export function JoinPage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm<JoinFormValues>();

  const redirectTarget =
    (location.state as { from?: string } | null)?.from ?? (session.isAdmin ? '/admin' : '/');

  const joinMutation = useMutation({
    mutationFn: (values: JoinFormValues) =>
      api.post<JoinResult>('/auth/join', {
        inviteCode: values.inviteCode.trim().toUpperCase(),
        nickname: values.nickname.trim(),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.me() });
      message.success('已加入家庭');
      navigate(redirectTarget, { replace: true });
    },
  });

  if (session.phase === 'authenticated') {
    return <Navigate to={redirectTarget} replace />;
  }

  const errorMessage = (() => {
    const error = joinMutation.error;
    if (!error) return null;
    if (isApiError(error, 'RATE_LIMITED')) return '尝试过于频繁，请稍后再试';
    if (isApiError(error, 'VALIDATION_ERROR')) return '邀请码或昵称格式不正确';
    if (isApiError(error)) return error.message;
    return '网络异常，请稍后重试';
  })();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center gap-4 p-4">
      <header className="text-center">
        <h1 className="text-xl font-semibold">今天吃什么</h1>
        <p className="mt-1 text-sm text-ink-muted">输入家庭邀请码加入</p>
      </header>

      <Card>
        {errorMessage ? (
          <Alert className="mb-3" type="error" showIcon message={errorMessage} />
        ) : null}
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => joinMutation.mutate(values)}
        >
          <Form.Item
            name="inviteCode"
            label="邀请码"
            rules={[{ required: true, len: 6, message: '请输入 6 位邀请码' }]}
            normalize={(value: string | undefined) => (value ?? '').toUpperCase().replace(/\s/g, '')}
          >
            <Input
              size="large"
              placeholder="例如 PLJUH7"
              maxLength={6}
              prefix={<Ticket size={16} />}
              autoComplete="off"
            />
          </Form.Item>
          <Form.Item
            name="nickname"
            label="昵称"
            rules={[{ required: true, min: 1, max: 20, message: '昵称 1-20 字' }]}
          >
            <Input size="large" placeholder="家人都认识的名字" maxLength={20} />
          </Form.Item>
          <Button
            type="primary"
            size="large"
            htmlType="submit"
            block
            loading={joinMutation.isPending}
            icon={<LogIn size={16} />}
          >
            加入家庭
          </Button>
        </Form>
      </Card>

      <p className="text-center text-xs text-ink-muted">
        邀请码由家庭管理员生成；
        <Link className="text-brand" to="/admin">
          管理员登录
        </Link>
      </p>
    </main>
  );
}
