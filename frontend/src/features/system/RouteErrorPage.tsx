import { Button, Result } from 'antd';
import { useEffect } from 'react';
import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router';

/**
 * 路由级错误边界（plan.md Phase 7「错误摘要」）：
 * 任何页面渲染异常都不再暴露技术堆栈，只给可操作的中文提示；
 * 具体错误写入 console 便于排查（生产构建不含 source map）。
 */
export function RouteErrorPage() {
  const error = useRouteError();
  const navigate = useNavigate();

  useEffect(() => {
    // 仅在控制台保留技术细节，界面不展示
    console.error('[route-error]', error);
  }, [error]);

  const isNotFound = isRouteErrorResponse(error) && error.status === 404;
  const title = isNotFound ? '页面不存在' : '页面出了点问题';
  const subtitle = isNotFound
    ? '链接可能已经失效，返回首页继续使用吧。'
    : '已经记录这次异常。可以重试，或返回首页继续使用。';

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas p-4">
      <Result
        status={isNotFound ? '404' : 'error'}
        title={title}
        subTitle={subtitle}
        extra={[
          <Button key="home" type="primary" onClick={() => navigate('/', { replace: true })}>
            返回首页
          </Button>,
          <Button key="retry" onClick={() => window.location.reload()}>
            重试
          </Button>,
        ]}
      />
    </div>
  );
}
