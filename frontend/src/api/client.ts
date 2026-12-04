import type { ApiErrorBody, ApiSuccess } from './types';

/**
 * 统一 API 客户端（spec.md §7）。
 * - 所有请求 credentials: 'include'（HttpOnly 会话 Cookie，spec.md §4）；
 * - 写操作按需携带 Idempotency-Key、version 或自定义头（如 X-Setup-Token）；
 * - 后端错误统一映射为 ApiError，页面按 code 分派（spec.md §7.3）。
 */

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | undefined;
  readonly details: unknown;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    requestId?: string | undefined;
    details?: unknown;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    this.details = params.details;
  }
}

/** 按错误码判断，例如 isApiError(error, 'ORDER_LOCKED')。 */
export function isApiError(error: unknown, code?: string): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}

/**
 * 单次提交意图内复用同一个幂等键（spec.md SDD-0.5 #6）。
 * 注意：部署环境为**非安全上下文**（http://IP:8080），`crypto.randomUUID` 不可用，
 * 必须回退到 Math.random 组合；后端只要求 ≤100 字符的唯一串。
 */
export function createIdempotencyKey(): string {
  const webCrypto = globalThis.crypto;
  if (typeof webCrypto?.randomUUID === 'function') {
    return webCrypto.randomUUID();
  }
  const rand = () => Math.random().toString(36).slice(2, 10);
  return `idem-${Date.now().toString(36)}-${rand()}-${rand()}`;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/** 写操作的附加参数：幂等键与自定义请求头（如 X-Setup-Token）。 */
export interface WriteOptions {
  idempotencyKey?: string;
  headers?: Record<string, string>;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, idempotencyKey, headers: extraHeaders, signal } = options;

  const headers = new Headers({ Accept: 'application/json' });
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (idempotencyKey) {
    headers.set('Idempotency-Key', idempotencyKey);
  }
  for (const [key, value] of Object.entries(extraHeaders ?? {})) {
    headers.set(key, value);
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const payload = (await response.json().catch(() => null)) as
    | ApiSuccess<T>
    | ApiErrorBody
    | null;

  if (!response.ok) {
    const error = payload && 'error' in payload ? payload.error : undefined;
    throw new ApiError({
      status: response.status,
      code: error?.code ?? 'UNKNOWN_ERROR',
      message: error?.message ?? `请求失败（HTTP ${response.status}）`,
      requestId: error?.requestId,
      details: error?.details,
    });
  }

  return (payload as ApiSuccess<T>).data;
}

/** 图片上传（multipart/form-data，spec.md §7.5）。 */
async function upload<T>(path: string, file: File, fieldName = 'file'): Promise<T> {
  const formData = new FormData();
  formData.append(fieldName, file);

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    credentials: 'include',
    body: formData,
  });

  const payload = (await response.json().catch(() => null)) as
    | ApiSuccess<T>
    | ApiErrorBody
    | null;

  if (!response.ok) {
    const error = payload && 'error' in payload ? payload.error : undefined;
    throw new ApiError({
      status: response.status,
      code: error?.code ?? 'UNKNOWN_ERROR',
      message: error?.message ?? `上传失败（HTTP ${response.status}）`,
      requestId: error?.requestId,
      details: error?.details,
    });
  }

  return (payload as ApiSuccess<T>).data;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { method: 'GET', signal }),
  post: <T>(path: string, body?: unknown, options: WriteOptions = {}) =>
    request<T>(path, { method: 'POST', body, ...options }),
  patch: <T>(path: string, body?: unknown, options: WriteOptions = {}) =>
    request<T>(path, { method: 'PATCH', body, ...options }),
  put: <T>(path: string, body?: unknown, options: WriteOptions = {}) =>
    request<T>(path, { method: 'PUT', body, ...options }),
  delete: <T>(path: string, options: WriteOptions = {}) =>
    request<T>(path, { method: 'DELETE', ...options }),
  upload,
};
