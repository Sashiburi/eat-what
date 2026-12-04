import type { ThemeConfig } from 'antd';

/**
 * Ant Design theme token（H5-UI-UX-Design.md §2）。
 * 只在此处定义品牌色与控件尺寸；禁止用 Tailwind 复制一套组件主题，
 * 也禁止覆盖 .ant-* 内部类（spec.md §2.1）。
 */
export const antdTheme: ThemeConfig = {
  token: {
    colorPrimary: '#b94f3c',
    colorSuccess: '#2f7650',
    colorWarning: '#a86619',
    colorError: '#b93832',
    colorTextBase: '#202521',
    colorBgBase: '#ffffff',
    colorBorder: '#dde3dd',
    borderRadius: 8,
    // 触控目标不小于 44px（H5-UI-UX-Design.md §6）
    controlHeight: 44,
    fontSize: 14,
    fontFamily:
      'system-ui, -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  },
  components: {
    Button: { fontWeight: 500 },
    Segmented: { itemSelectedBg: '#ffffff' },
  },
};
