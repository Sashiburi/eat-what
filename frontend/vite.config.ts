import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        // Origin 约束（spec.md §4.1）：浏览器发出的 Origin 是 http://localhost:5173，
        // 而后端 originGuard 校验 Origin === PUBLIC_BASE_URL（后端开发默认
        // http://localhost:3000）。这里在代理层显式改写，本地开发无需改后端配置。
        headers: { origin: 'http://localhost:3000' },
      },
      '/uploads': {
        target: 'http://localhost:3000',
      },
    },
  },
  build: {
    // 生产构建不输出 source map 到公开目录（spec.md §13）。
    sourcemap: false,
    rollupOptions: {
      output: {
        // 页面级代码由 route.lazy 自动分包（src/app/router.tsx）。
        // 这里用**函数式**分配：只把长期稳定的框架依赖固定成 vendor 块；
        // antd 及其 rc-* 依赖交给 Rollup 按实际引用关系拆分，
        // 避免对象式写法把整包（含未使用的 TimePicker/rc-picker 等）塞进首屏。
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/react-router/') ||
            id.includes('/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (
            id.includes('@tanstack') ||
            id.includes('/zustand/') ||
            id.includes('/dayjs/')
          ) {
            return 'vendor-data';
          }
          return undefined;
        },
      },
    },
    // antd 单块仍超过默认 500kB：体积来自组件库本身，无法再拆；
    // 首屏不加载管理端页面（route.lazy），成员端首屏 HTML + 关键 chunk 已明显小于原单包。
    chunkSizeWarningLimit: 700,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    css: false,
    restoreMocks: true,
    include: ['tests/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['tests/e2e/**'],
  },
});
