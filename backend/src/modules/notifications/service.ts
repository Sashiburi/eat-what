import type { DatabaseHandle } from '../../db/client.js';
import { createUlid } from '../../lib/ids.js';

export type NotificationType =
  | 'DISH_POOL_UPDATED'
  | 'ORDER_SUBMITTED'
  | 'ORDER_STATUS_CHANGED'
  | 'CHANGE_REQUIRED'
  | 'ORDER_CANCELLED'
  | 'ORDER_MODIFIED'
  | 'MISSING_ORDER'
  | 'SERVED_OVERDUE';

export type NotificationInput = {
  familyId: string;
  actorMemberId?: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType?: 'DISH' | 'DISH_TYPE' | 'ORDER' | 'MEAL';
  entityId?: string;
  dedupeKey: string;
  now: string;
  recipientRole?: 'ADMIN' | 'DINER';
};

function settingKey(type: NotificationType): 'dishPoolUpdates' | 'orderUpdates' | 'reminders' {
  if (type === 'DISH_POOL_UPDATED') return 'dishPoolUpdates';
  if (type === 'MISSING_ORDER' || type === 'SERVED_OVERDUE') return 'reminders';
  return 'orderUpdates';
}

function isEnabled(settingsJson: string, type: NotificationType): boolean {
  try {
    const settings = JSON.parse(settingsJson) as Record<string, unknown>;
    const value = settings[settingKey(type)];
    return value !== false;
  } catch {
    return true;
  }
}

export function notifyFamily(database: DatabaseHandle, input: NotificationInput): void {
  const recipients = database.sqlite.prepare(`
    SELECT id, notification_settings_json AS notificationSettingsJson
    FROM members
    WHERE family_id = ? AND active = 1 AND (? IS NULL OR id <> ?)
      AND (? IS NULL OR role = ?)
  `).all(input.familyId, input.actorMemberId ?? null, input.actorMemberId ?? null, input.recipientRole ?? null, input.recipientRole ?? null) as Array<{ id: string; notificationSettingsJson: string }>;

  const insert = database.sqlite.prepare(`
    INSERT OR IGNORE INTO notifications
      (id, family_id, recipient_member_id, type, title, body, entity_type, entity_id, dedupe_key, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const recipient of recipients) {
    if (!isEnabled(recipient.notificationSettingsJson, input.type)) continue;
    insert.run(
      createUlid(), input.familyId, recipient.id, input.type, input.title, input.body,
      input.entityType ?? null, input.entityId ?? null, `${input.dedupeKey}:${recipient.id}`, input.now, input.now
    );
  }
}

export function writeAuditLog(
  database: DatabaseHandle,
  input: { familyId: string; actorMemberId: string; action: string; entityType: string; entityId: string; summary: Record<string, unknown>; requestId: string; now: string }
): void {
  database.sqlite.prepare(`
    INSERT INTO audit_logs
      (id, family_id, actor_member_id, action, entity_type, entity_id, summary_json, request_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    createUlid(), input.familyId, input.actorMemberId, input.action, input.entityType, input.entityId,
    JSON.stringify(input.summary), input.requestId, input.now, input.now
  );
}
