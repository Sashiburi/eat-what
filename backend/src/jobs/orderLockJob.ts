import type { DatabaseHandle } from '../db/client.js';
import { createUlid } from '../lib/ids.js';
import { businessDate, nowUtc } from '../lib/time.js';
import { notifyFamily } from '../modules/notifications/service.js';

/**
 * 订单日 0 点锁定扫描：将订单日已到（order_date <= 今天）且仍为
 * `status='PLACED' AND locked=0` 且**订单日已过**的订单原子置为 locked=1，
 * 并写入 LOCK 状态日志与 ORDER_LOCKED 通知。
 * 锁定时机：订单日当天 24 点（Asia/Shanghai）之后（`order_date < 业务日期`）。
 * 任务幂等：dedupe key 为 `order-locked:{familyId}:{orderId}:{orderDate}`。
 */
export function runOrderLockScan(database: DatabaseHandle, date = new Date()): number {
  const today = businessDate(date);
  const now = nowUtc();
  const candidates = database.sqlite.prepare(`
    SELECT id, family_id AS familyId, member_id AS memberId, order_date AS orderDate, meal_type AS mealType
    FROM orders
    WHERE status = 'PLACED' AND locked = 0 AND order_date < ?
  `).all(today) as Array<{ id: string; familyId: string; memberId: string; orderDate: string; mealType: string }>;

  let count = 0;
  for (const order of candidates) {
    const locked = database.sqlite.transaction(() => {
      const result = database.sqlite.prepare('UPDATE orders SET locked = 1, updated_at = ? WHERE id = ? AND status = \'PLACED\' AND locked = 0').run(now, order.id);
      if (result.changes === 0) return false;
      database.sqlite.prepare('INSERT INTO order_status_logs (id, order_id, actor_member_id, event, from_value, to_value, reason, created_at) VALUES (?, ?, ?, \'LOCK\', \'locked=0\', \'locked=1\', ?, ?)').run(createUlid(), order.id, order.memberId, '', now);
      notifyFamily(database, {
        familyId: order.familyId,
        type: 'ORDER_LOCKED',
        title: '订单已锁定',
        body: `${order.orderDate} ${order.mealType} 的订单已到订单日，自动锁定，不能再修改或取消`,
        entityType: 'ORDER',
        entityId: order.id,
        dedupeKey: `order-locked:${order.familyId}:${order.id}:${order.orderDate}`,
        now
      });
      return true;
    })();
    if (locked) count += 1;
  }
  return count;
}
