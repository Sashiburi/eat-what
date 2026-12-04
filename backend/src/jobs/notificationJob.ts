import type { DatabaseHandle } from '../db/client.js';
import { businessDate, nowUtc, shiftIsoDate } from '../lib/time.js';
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
    // 餐次提醒：到达提醒时间且该餐次尚无 PLACED 订单时，提醒家庭成员点菜
    const settings = database.sqlite.prepare('SELECT meal_type AS mealType, reminder_times_json AS reminderTimesJson FROM meal_settings WHERE family_id = ?').all(family.id) as Array<{ mealType: string; reminderTimesJson: string }>;
    for (const setting of settings) {
      if (!readReminderTimes(setting.reminderTimesJson).includes(currentTime)) continue;
      const hasOrder = database.sqlite.prepare("SELECT 1 FROM orders WHERE family_id = ? AND order_date = ? AND meal_type = ? AND status = 'PLACED'").get(family.id, today, setting.mealType);
      if (hasOrder) continue;
      notifyFamily(database, {
        familyId: family.id,
        type: 'MISSING_ORDER',
        title: '别忘了点菜',
        body: `${today} ${setting.mealType} 还没有点菜`,
        entityType: 'MEAL',
        dedupeKey: `missing-order:${family.id}:${today}:${setting.mealType}:${currentTime}`,
        now,
        recipientRole: 'MEMBER'
      });
    }

    // 用餐结果缺失提醒：订单日已过（order_date < 今天）仍无用餐结果时，提醒管理员标记
    const pendingResults = database.sqlite.prepare(`
      SELECT id, order_date AS orderDate, meal_type AS mealType
      FROM orders
      WHERE family_id = ? AND status = 'PLACED' AND meal_result IS NULL AND order_date < ?
    `).all(family.id, today) as Array<{ id: string; orderDate: string; mealType: string }>;
    for (const order of pendingResults) {
      notifyFamily(database, {
        familyId: family.id,
        type: 'MEAL_RESULT_MARKED',
        title: '待标记用餐结果',
        body: `${order.orderDate} ${order.mealType} 的订单还没有标记用餐结果`,
        entityType: 'ORDER',
        entityId: order.id,
        dedupeKey: `meal-result-pending:${family.id}:${order.id}:${shiftIsoDate(order.orderDate, 1)}`,
        now,
        recipientRole: 'ADMIN'
      });
    }
  }
}
