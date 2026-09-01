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

export { businessTimeZone };
