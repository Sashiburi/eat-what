import { Button } from 'antd';
import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-4xl font-semibold text-brand">404</p>
      <h1 className="text-lg font-medium">页面不存在</h1>
      <p className="text-sm text-ink-muted">链接可能已失效，或页面尚未实现。</p>
      <Link to="/">
        <Button type="primary">回到首页</Button>
      </Link>
    </main>
  );
}
