import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Vitest 未开启 globals，RTL 的自动清理不会生效；显式注册，避免测试间 DOM 累积。
afterEach(() => {
  cleanup();
});
