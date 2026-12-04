import { isApiError } from './client';

/**
 * 业务错误码 → 用户可读文案（spec.md §7.3）。
 * 覆盖后端全部 AppError code（2026-10-08 从 backend 源码提取，共 19 个）；
 * 未收录的 code 回退到服务端 message，网络异常回退到统一文案。
 */
export const ERROR_MESSAGES: Record<string, string> = {
  // 通用
  VALIDATION_ERROR: '提交内容不符合要求，请检查后重试',
  UNAUTHENTICATED: '登录状态已失效，请重新登录',
  FORBIDDEN: '没有权限执行该操作',
  NOT_FOUND: '内容不存在或已被移除',
  SERVICE_NOT_READY: '服务尚未就绪，请稍后重试',
  ORIGIN_NOT_ALLOWED: '请求来源不被允许，请从本站页面操作',
  SYSTEM_ALREADY_INITIALIZED: '家庭已经初始化完成',
  RESOURCE_VERSION_CONFLICT: '内容已被他人更新，请刷新后重试',
  USERNAME_TAKEN: '该用户名已被占用，请换一个',

  // 订单与用餐结果
  ORDER_LOCKED: '订单日已过，订单已锁定，不能再修改或取消',
  ORDER_ALREADY_EXISTS: '该日期和餐次已经存在订单',
  ORDER_VERSION_CONFLICT: '订单已被更新，请刷新后重试',
  DATE_OUT_OF_RANGE: '日期超出可选范围（只能选择今天起 4 天内）',
  IDEMPOTENCY_KEY_REUSED: '提交内容已变更，请重新提交',
  MEAL_RESULT_ALREADY_SET: '用餐结果已记录，不能重复标记',
  REVIEW_NOT_ALLOWED: '暂时不能评价（需先标记「已用餐」，且只能修改 24 小时内提交的评价）',

  // 菜品与图片库
  DISH_NOT_AVAILABLE: '所选菜品已下架，请刷新后重新选择',
  DISH_TYPE_NOT_AVAILABLE: '所选菜品类型不可用，请刷新后重试',
  IMAGE_NOT_AVAILABLE: '图片不存在或不属于当前家庭',
  DISH_IMAGE_IN_USE: '该图片仍被菜品引用，不能删除',
};

/** 网络异常或未收录错误码的兜底文案。 */
export const FALLBACK_ERROR_MESSAGE = '网络异常，请检查网络后重试';

/** 取错误的可展示文案：优先业务码映射，其次服务端 message，最后兜底。 */
export function errorMessage(error: unknown): string {
  if (isApiError(error)) {
    return ERROR_MESSAGES[error.code] ?? error.message ?? FALLBACK_ERROR_MESSAGE;
  }
  return FALLBACK_ERROR_MESSAGE;
}
