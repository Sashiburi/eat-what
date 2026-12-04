const businessTimeZone = 'Asia/Shanghai';

function dateParts(date: Date): { year: string; month: string; day: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: businessTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  return {
    year: parts.year ?? '',
    month: parts.month ?? '',
    day: parts.day ?? ''
  };
}

export function nowUtc(): string {
  return new Date().toISOString();
}

export function businessDate(date = new Date()): string {
  const { year, month, day } = dateParts(date);
  return `${year}-${month}-${day}`;
}

export function businessDateWindow(date = new Date(), days = 4): string[] {
  const { year, month, day } = dateParts(date);
  const start = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return Array.from({ length: days }, (_, offset) => {
    const current = new Date(start);
    current.setUTCDate(start.getUTCDate() + offset);
    return current.toISOString().slice(0, 10);
  });
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

/**
 * 将 `YYYY-MM-DD` 业务日期平移指定天数，返回新的业务日期字符串。
 */
export function shiftIsoDate(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/**
 * 订单锁定判定：**订单日当天 24 点（Asia/Shanghai）之后**才视为锁定。
 * 即订单日当天仍可修改、取消与补点，次日 0 点起一律拒绝写操作（`orderDate < 业务日期`）。
 *
 * 注意：不要用本函数判断「用餐是否已发生」—— 用餐结果标记应使用 hasReachedOrderDate。
 */
export function isOrderLocked(orderDate: string, date = new Date()): boolean {
  return orderDate < businessDate(date);
}

/**
 * 订单日是否已到达（含当天）：用于「用餐结果标记」等与用餐发生相关的判定。
 * 用餐发生在订单日当天，因此订单日到达即可标记，与是否锁定无关。
 */
export function hasReachedOrderDate(orderDate: string, date = new Date()): boolean {
  return orderDate <= businessDate(date);
}

/**
 * 判断业务日期是否可点餐：今天起共 4 个自然日（含当天）。
 */
export function isWithinOrderWindow(orderDate: string, date = new Date()): boolean {
  return businessDateWindow(date).includes(orderDate);
}

export { businessTimeZone };
