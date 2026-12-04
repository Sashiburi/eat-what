import { defineConfig } from '@playwright/test';

/**
 * E2E 基线：测试内显式设置视口（320/375/390/430/768/1024/1280），
 * 统一在 Chromium 上运行；真实设备矩阵在 Phase 7 扩展。
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: 'npm run dev',
    port: 5173,
    reuseExistingServer: true,
  },
});
