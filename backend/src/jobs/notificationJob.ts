import type { DatabaseHandle } from '../db/client.js';
import { businessDate, nowUtc } from '../lib/time.js';
import { notifyFamily } from '../modules/notifications/service.js';

function localTime(date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23'
  }).format(date);
}

function readReminderTimes(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function runNotificationJobs(database: DatabaseHandle, date = new Date()): void {
  const now = nowUtc();
  const currentTime = localTime(date);
  const today = businessDate(date);
  const families = database.sqlite.prepare('SELECT id FROM families').all() as Array<{ id: string }>;

  for (const family of families) {
    const settings = database.sqlite.prepare('SELECT meal_type AS mealType, reminder_times_json AS reminderTimesJson FROM meal_settings WHERE family_id = ?').all(family.id) as Array<{ mealType: string; reminderTimesJson: string }>;
    for (const setting of settings) {
      if (!readReminderTimes(setting.reminderTimesJson).includes(currentTime)) continue;
      const hasOrder = database.sqlite.prepare('SELECT 1 FROM orders WHERE family_id = ? AND order_date = ? AND meal_type = ? AND status <> \'CANCELLED\'').get(family.id, today, setting.mealType);
      if (hasOrder) continue;
      notifyFamily(database, {
        familyId: family.id,
        type: 'MISSING_ORDER',
        title: '别忘了点菜',
        body: `${today} ${setting.mealType} 还没有点菜`,
        entityType: 'MEAL',
        dedupeKey: `missing-order:${family.id}:${today}:${setting.mealType}:${currentTime}`,
        now,
        recipientRole: 'DINER'
      });
    }

    const overdueOrders = database.sqlite.prepare(`
      SELECT id, order_date AS orderDate, meal_type AS mealType, updated_at AS updatedAt
      FROM orders
      WHERE family_id = ? AND status = 'SERVED'
        AND julianday(?) - julianday(updated_at) >= 0.25
    `).all(family.id, now) as Array<{ id: string; orderDate: string; mealType: string; updatedAt: string }>;
    for (const order of overdueOrders) {
      notifyFamily(database, {
        familyId: family.id,
        type: 'SERVED_OVERDUE',
        title: '订单待完成',
        body: `${order.orderDate} ${order.mealType} 已出餐超过 6 小时`,
        entityType: 'ORDER',
        entityId: order.id,
        dedupeKey: `served-overdue:${family.id}:${order.id}:${order.updatedAt}`,
        now,
        recipientRole: 'ADMIN'
      });
    }
  }
}
