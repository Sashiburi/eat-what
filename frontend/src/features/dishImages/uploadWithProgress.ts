import { ApiError, apiBaseUrl } from '@/api/client';
import type { ApiErrorBody, ApiSuccess, DishImageUploadResult } from '@/api/types';

/**
 * 带进度的图片上传（plan.md Phase 5：上传需展示进度）。
 * fetch 无法上报上传进度，因此改用 XHR；错误结构与 api 客户端保持一致（ApiError）。
 */
export function uploadDishImageWithProgress(
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<DishImageUploadResult> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${apiBaseUrl}/dish-images`);
    xhr.withCredentials = true;
    xhr.responseType = 'text';

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      let payload: ApiSuccess<DishImageUploadResult> | ApiErrorBody | null = null;
      try {
        payload = JSON.parse(xhr.responseText) as ApiSuccess<DishImageUploadResult> | ApiErrorBody;
      } catch {
        payload = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && payload && 'data' in payload) {
        resolve(payload.data);
        return;
      }

      const error = payload && 'error' in payload ? payload.error : undefined;
      reject(
        new ApiError({
          status: xhr.status,
          code: error?.code ?? 'UNKNOWN_ERROR',
          message: error?.message ?? `上传失败（HTTP ${xhr.status}）`,
          requestId: error?.requestId,
          details: error?.details,
        }),
      );
    };

    xhr.onerror = () => {
      reject(
        new ApiError({ status: 0, code: 'NETWORK_ERROR', message: '网络异常，上传失败，请重试' }),
      );
    };

    xhr.onabort = () => {
      reject(new ApiError({ status: 0, code: 'UPLOAD_ABORTED', message: '上传已取消' }));
    };

    signal?.addEventListener('abort', () => xhr.abort(), { once: true });

    xhr.send(formData);
  });
}
