import { describe, expect, it } from 'vitest';
import {
  MAX_DISH_IMAGE_BYTES,
  formatFileSize,
  precheckDishImage,
} from '@/features/dishImages/upload';

/** 构造指定类型与大小的假文件（jsdom 的 File.size 只读，需覆写）。 */
function fakeFile(type: string, size: number): File {
  const file = new File(['x'], 'photo', { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('图片上传预检（Phase 5 门禁）', () => {
  it('接受 jpg / png / webp', () => {
    expect(precheckDishImage(fakeFile('image/jpeg', 1024)).ok).toBe(true);
    expect(precheckDishImage(fakeFile('image/png', 1024)).ok).toBe(true);
    expect(precheckDishImage(fakeFile('image/webp', 1024)).ok).toBe(true);
  });

  it('拒绝其他格式并给出原因', () => {
    const result = precheckDishImage(fakeFile('image/gif', 1024));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('JPEG');
  });

  it('恰好 2MB 通过，超出 1 字节即拒绝并显示当前大小', () => {
    expect(precheckDishImage(fakeFile('image/png', MAX_DISH_IMAGE_BYTES)).ok).toBe(true);

    const result = precheckDishImage(fakeFile('image/png', MAX_DISH_IMAGE_BYTES + 1));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('2MB');
    expect(result.message).toContain('2.0MB');
  });

  it('拒绝空文件', () => {
    const result = precheckDishImage(fakeFile('image/png', 0));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('为空');
  });

  it('体积展示单位正确', () => {
    expect(formatFileSize(512)).toBe('512B');
    expect(formatFileSize(2048)).toBe('2KB');
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3.0MB');
  });
});
