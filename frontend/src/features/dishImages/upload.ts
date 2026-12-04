/**
 * 图片上传的前端预检（plan.md Phase 5 门禁）：
 * 类型仅 jpg/png/webp，大小 ≤2MB；服务端另有限制（multer 5MB + sharp 压缩到 1600px 内）。
 * 预检只用于快速反馈，最终仍以服务端校验为准。
 */

export const MAX_DISH_IMAGE_BYTES = 2 * 1024 * 1024;

export const ALLOWED_DISH_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const DISH_IMAGE_ACCEPT = ALLOWED_DISH_IMAGE_TYPES.join(',');

export interface ImagePrecheckResult {
  ok: boolean;
  /** 不通过时的用户可读原因 */
  message?: string;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

/** 上传前预检：类型与大小。返回 ok=false 时直接展示 message，不发起请求。 */
export function precheckDishImage(file: File): ImagePrecheckResult {
  if (!ALLOWED_DISH_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_DISH_IMAGE_TYPES)[number])) {
    return { ok: false, message: '仅支持 JPEG、PNG 或 WebP 格式的图片' };
  }
  if (file.size > MAX_DISH_IMAGE_BYTES) {
    return {
      ok: false,
      message: `图片不能超过 2MB（当前 ${formatFileSize(file.size)}）`,
    };
  }
  if (file.size === 0) {
    return { ok: false, message: '图片内容为空，请重新选择' };
  }
  return { ok: true };
}
