import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const timestamps = {
  createdAt: text('created_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`)
};

const createdAtOnly = {
  createdAt: text('created_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`)
};

export const families = sqliteTable('families', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  inviteCodeDigest: text('invite_code_digest').notNull(),
  timezone: text('timezone').notNull().default('Asia/Shanghai'),
  version: integer('version').notNull().default(1),
  ...timestamps
}, (table) => [uniqueIndex('families_invite_code_digest_uq').on(table.inviteCodeDigest)]);

export const members = sqliteTable('members', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => families.id),
  nickname: text('nickname').notNull(),
  /** 管理员登录用户名（全局唯一；成员通过邀请码加入，无凭据） */
  username: text('username'),
  /** 管理员密码摘要（scrypt，格式见 lib/password.ts） */
  passwordHash: text('password_hash'),
  role: text('role', { enum: ['ADMIN', 'MEMBER'] }).notNull(),
  canEditMenu: integer('can_edit_menu').notNull().default(0),
  preferencesJson: text('preferences_json').notNull().default('{}'),
  notificationSettingsJson: text('notification_settings_json').notNull().default('{}'),
  active: integer('active').notNull().default(1),
  version: integer('version').notNull().default(1),
  ...timestamps
}, (table) => [index('members_family_idx').on(table.familyId), uniqueIndex('members_username_uq').on(table.username)]);

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  memberId: text('member_id').notNull().references(() => members.id),
  tokenDigest: text('token_digest').notNull(),
  expiresAt: text('expires_at').notNull(),
  absoluteExpiresAt: text('absolute_expires_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
  revokedAt: text('revoked_at'),
  ...timestamps
}, (table) => [uniqueIndex('sessions_token_digest_uq').on(table.tokenDigest), index('sessions_member_idx').on(table.memberId)]);

export const mealSettings = sqliteTable('meal_settings', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => families.id),
  mealType: text('meal_type', { enum: ['breakfast', 'lunch', 'dinner'] }).notNull(),
  reminderTimesJson: text('reminder_times_json').notNull().default('[]'),
  version: integer('version').notNull().default(1),
  ...timestamps
}, (table) => [uniqueIndex('meal_settings_family_meal_uq').on(table.familyId, table.mealType)]);

export const dishImages = sqliteTable('dish_images', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => families.id),
  relativePath: text('relative_path').notNull(),
  originalName: text('original_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  referenceCount: integer('reference_count').notNull().default(0),
  uploadedBy: text('uploaded_by').notNull().references(() => members.id),
  ...createdAtOnly
}, (table) => [uniqueIndex('dish_images_relative_path_uq').on(table.relativePath), index('dish_images_cleanup_idx').on(table.referenceCount, table.createdAt)]);

export const dishes = sqliteTable('dishes', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => families.id),
  name: text('name').notNull(),
  imageId: text('image_id').references(() => dishImages.id),
  description: text('description').notNull().default(''),
  ingredientsJson: text('ingredients_json').notNull().default('[]'),
  tasteTagsJson: text('taste_tags_json').notNull().default('[]'),
  nutritionTagsJson: text('nutrition_tags_json').notNull().default('[]'),
  applicableMealsJson: text('applicable_meals_json').notNull(),
  optionsJson: text('options_json').notNull().default('[]'),
  prepMinutes: integer('prep_minutes'),
  displayOrder: integer('display_order').notNull().default(0),
  recommended: integer('recommended').notNull().default(0),
  status: text('status', { enum: ['ACTIVE', 'INACTIVE'] }).notNull().default('ACTIVE'),
  adminNote: text('admin_note').notNull().default(''),
  version: integer('version').notNull().default(1),
  ...timestamps
}, (table) => [index('dishes_family_status_idx').on(table.familyId, table.status), index('dishes_family_order_idx').on(table.familyId, table.displayOrder)]);

export const dishTypes = sqliteTable('dish_types', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => families.id),
  name: text('name').notNull(),
  displayOrder: integer('display_order').notNull().default(0),
  status: text('status', { enum: ['ACTIVE', 'INACTIVE'] }).notNull().default('ACTIVE'),
  version: integer('version').notNull().default(1),
  ...timestamps
}, (table) => [index('dish_types_family_status_idx').on(table.familyId, table.status), uniqueIndex('dish_types_family_name_uq').on(table.familyId, table.name)]);

export const dishTypeAssignments = sqliteTable('dish_type_assignments', {
  dishId: text('dish_id').notNull().references(() => dishes.id),
  dishTypeId: text('dish_type_id').notNull().references(() => dishTypes.id),
  createdAt: text('created_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`)
}, (table) => [primaryKey({ columns: [table.dishId, table.dishTypeId] }), index('dish_type_assignments_type_dish_idx').on(table.dishTypeId, table.dishId), index('dish_type_assignments_dish_type_idx').on(table.dishId, table.dishTypeId)]);

export const orders = sqliteTable('orders', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => families.id),
  memberId: text('member_id').notNull().references(() => members.id),
  orderDate: text('order_date').notNull(),
  mealType: text('meal_type', { enum: ['breakfast', 'lunch', 'dinner'] }).notNull(),
  status: text('status', { enum: ['PENDING', 'PLACED'] }).notNull(),
  locked: integer('locked').notNull().default(0),
  mealResult: text('meal_result', { enum: ['EATEN', 'UNEATEN'] }),
  mealResultNote: text('meal_result_note'),
  mealResultAt: text('meal_result_at'),
  mealResultBy: text('meal_result_by').references(() => members.id),
  note: text('note').notNull().default(''),
  version: integer('version').notNull().default(1),
  submittedAt: text('submitted_at'),
  lastModifiedAt: text('last_modified_at').notNull(),
  lastModifiedBy: text('last_modified_by').references(() => members.id),
  cancelledAt: text('cancelled_at'),
  cancelReason: text('cancel_reason'),
  ...timestamps
}, (table) => [uniqueIndex('orders_family_date_meal_uq').on(table.familyId, table.orderDate, table.mealType), index('orders_family_date_idx').on(table.familyId, table.orderDate), index('orders_family_status_idx').on(table.familyId, table.status), index('orders_lock_scan_idx').on(table.status, table.locked, table.orderDate)]);

export const orderItems = sqliteTable('order_items', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull().references(() => orders.id),
  dishId: text('dish_id').references(() => dishes.id),
  quantity: integer('quantity').notNull(),
  selectedOptionsJson: text('selected_options_json').notNull().default('[]'),
  snapshotJson: text('snapshot_json').notNull(),
  displayOrder: integer('display_order').notNull().default(0),
  ...timestamps
}, (table) => [index('order_items_order_idx').on(table.orderId)]);

export const orderStatusLogs = sqliteTable('order_status_logs', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull().references(() => orders.id),
  actorMemberId: text('actor_member_id').notNull().references(() => members.id),
  event: text('event', { enum: ['SUBMIT', 'MODIFY', 'CANCEL', 'LOCK', 'MEAL_RESULT'] }).notNull(),
  fromValue: text('from_value'),
  toValue: text('to_value'),
  reason: text('reason').notNull().default(''),
  ...createdAtOnly
}, (table) => [index('order_status_logs_order_created_idx').on(table.orderId, table.createdAt)]);

export const mealReviews = sqliteTable('meal_reviews', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull().references(() => orders.id),
  memberId: text('member_id').notNull().references(() => members.id),
  tasteScore: integer('taste_score').notNull(),
  satiety: text('satiety', { enum: ['INSUFFICIENT', 'JUST_RIGHT', 'TOO_FULL'] }).notNull(),
  eatAgain: integer('eat_again').notNull(),
  comment: text('comment').notNull().default(''),
  ...timestamps
}, (table) => [uniqueIndex('meal_reviews_order_uq').on(table.orderId), index('meal_reviews_member_idx').on(table.memberId)]);

export const notifications = sqliteTable('notifications', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => families.id),
  recipientMemberId: text('recipient_member_id').notNull().references(() => members.id),
  type: text('type').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  dedupeKey: text('dedupe_key').notNull(),
  readAt: text('read_at'),
  ...timestamps
}, (table) => [uniqueIndex('notifications_dedupe_uq').on(table.dedupeKey), index('notifications_recipient_read_idx').on(table.recipientMemberId, table.readAt)]);

export const idempotencyKeys = sqliteTable('idempotency_keys', {
  id: text('id').primaryKey(),
  memberId: text('member_id').notNull().references(() => members.id),
  key: text('key').notNull(),
  requestHash: text('request_hash').notNull(),
  responseStatus: integer('response_status').notNull(),
  responseJson: text('response_json').notNull(),
  expiresAt: text('expires_at').notNull(),
  ...timestamps
}, (table) => [uniqueIndex('idempotency_member_key_uq').on(table.memberId, table.key), index('idempotency_expiry_idx').on(table.expiresAt)]);

export const auditLogs = sqliteTable('audit_logs', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => families.id),
  actorMemberId: text('actor_member_id').notNull().references(() => members.id),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  summaryJson: text('summary_json').notNull().default('{}'),
  requestId: text('request_id').notNull(),
  ...createdAtOnly
}, (table) => [index('audit_logs_family_created_idx').on(table.familyId, table.createdAt), index('audit_logs_entity_idx').on(table.entityType, table.entityId)]);
