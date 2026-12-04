import { StyleProvider } from '@ant-design/cssinjs';
import { QueryClientProvider } from '@tanstack/react-query';
import { App as AntdApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import type { ReactNode } from 'react';
import { queryClient } from './queryClient';
import { antdTheme } from './theme';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    // StyleProvider layer 把 antd 样式注入 antd 层，保证 Tailwind utility 优先（spec.md §3）
    <StyleProvider layer>
      <ConfigProvider
        theme={antdTheme}
        locale={zhCN}
        // 关闭中文两字按钮的自动空格（「重试」保持原样，便于文案与测试一致）
        button={{ autoInsertSpace: false }}
      >
        {/* AntdApp 提供 message / notification 的上下文：组件内用 App.useApp() 获取 */}
        <AntdApp>
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </AntdApp>
      </ConfigProvider>
    </StyleProvider>
  );
}
