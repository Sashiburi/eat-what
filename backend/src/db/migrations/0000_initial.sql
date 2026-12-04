CREATE TABLE `families` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `invite_code_digest` text NOT NULL,
  `timezone` text DEFAULT 'Asia/Shanghai' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `families_invite_code_digest_uq` ON `families` (`invite_code_digest`);
--> statement-breakpoint
CREATE TABLE `members` (
  `id` text PRIMARY KEY NOT NULL,
  `family_id` text NOT NULL REFERENCES `families`(`id`),
  `nickname` text NOT NULL,
  `role` text NOT NULL CHECK (`role` IN ('ADMIN', 'MEMBER')),
  `can_edit_menu` integer DEFAULT 0 NOT NULL CHECK (`can_edit_menu` IN (0, 1)),
  `preferences_json` text DEFAULT '{}' NOT NULL,
  `notification_settings_json` text DEFAULT '{}' NOT NULL,
  `active` integer DEFAULT 1 NOT NULL CHECK (`active` IN (0, 1)),
  `version` integer DEFAULT 1 NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `members_family_idx` ON `members` (`family_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `members_active_admin_uq` ON `members` (`family_id`) WHERE `active` = 1 AND `role` = 'ADMIN';
--> statement-breakpoint
CREATE TABLE `sessions` (
  `id` text PRIMARY KEY NOT NULL,
  `member_id` text NOT NULL REFERENCES `members`(`id`),
  `token_digest` text NOT NULL,
  `expires_at` text NOT NULL,
  `absolute_expires_at` text NOT NULL,
  `last_seen_at` text NOT NULL,
  `revoked_at` text,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_digest_uq` ON `sessions` (`token_digest`);
--> statement-breakpoint
CREATE INDEX `sessions_member_idx` ON `sessions` (`member_id`);
--> statement-breakpoint
CREATE TABLE `meal_settings` (
  `id` text PRIMARY KEY NOT NULL,
  `family_id` text NOT NULL REFERENCES `families`(`id`),
  `meal_type` text NOT NULL CHECK (`meal_type` IN ('breakfast', 'lunch', 'dinner')),
  `reminder_times_json` text DEFAULT '[]' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  UNIQUE(`family_id`, `meal_type`)
);
--> statement-breakpoint
CREATE TABLE `dish_images` (
  `id` text PRIMARY KEY NOT NULL,
  `family_id` text NOT NULL REFERENCES `families`(`id`),
  `relative_path` text NOT NULL,
  `original_name` text NOT NULL,
  `mime_type` text NOT NULL,
  `size_bytes` integer NOT NULL,
  `width` integer NOT NULL,
  `height` integer NOT NULL,
  `reference_count` integer DEFAULT 0 NOT NULL CHECK (`reference_count` >= 0),
  `uploaded_by` text NOT NULL REFERENCES `members`(`id`),
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dish_images_relative_path_uq` ON `dish_images` (`relative_path`);
--> statement-breakpoint
CREATE INDEX `dish_images_cleanup_idx` ON `dish_images` (`reference_count`, `created_at`);
--> statement-breakpoint
CREATE TABLE `dishes` (
  `id` text PRIMARY KEY NOT NULL,
  `family_id` text NOT NULL REFERENCES `families`(`id`),
  `name` text NOT NULL,
  `image_id` text REFERENCES `dish_images`(`id`),
  `description` text DEFAULT '' NOT NULL,
  `ingredients_json` text DEFAULT '[]' NOT NULL,
  `taste_tags_json` text DEFAULT '[]' NOT NULL,
  `nutrition_tags_json` text DEFAULT '[]' NOT NULL,
  `applicable_meals_json` text NOT NULL,
  `options_json` text DEFAULT '[]' NOT NULL,
  `prep_minutes` integer,
  `display_order` integer DEFAULT 0 NOT NULL,
  `recommended` integer DEFAULT 0 NOT NULL CHECK (`recommended` IN (0, 1)),
  `status` text DEFAULT 'ACTIVE' NOT NULL CHECK (`status` IN ('ACTIVE', 'INACTIVE')),
  `admin_note` text DEFAULT '' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `dishes_family_status_idx` ON `dishes` (`family_id`, `status`);
--> statement-breakpoint
CREATE INDEX `dishes_family_order_idx` ON `dishes` (`family_id`, `display_order`);
--> statement-breakpoint
CREATE TABLE `dish_types` (
  `id` text PRIMARY KEY NOT NULL,
  `family_id` text NOT NULL REFERENCES `families`(`id`),
  `name` text NOT NULL,
  `display_order` integer DEFAULT 0 NOT NULL,
  `status` text DEFAULT 'ACTIVE' NOT NULL CHECK (`status` IN ('ACTIVE', 'INACTIVE')),
  `version` integer DEFAULT 1 NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `dish_types_family_status_idx` ON `dish_types` (`family_id`, `status`);
--> statement-breakpoint
CREATE UNIQUE INDEX `dish_types_family_name_uq` ON `dish_types` (`family_id`, `name` COLLATE NOCASE);
--> statement-breakpoint
CREATE TABLE `dish_type_assignments` (
  `dish_id` text NOT NULL REFERENCES `dishes`(`id`),
  `dish_type_id` text NOT NULL REFERENCES `dish_types`(`id`),
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  PRIMARY KEY(`dish_id`, `dish_type_id`)
);
--> statement-breakpoint
CREATE INDEX `dish_type_assignments_type_dish_idx` ON `dish_type_assignments` (`dish_type_id`, `dish_id`);
--> statement-breakpoint
CREATE INDEX `dish_type_assignments_dish_type_idx` ON `dish_type_assignments` (`dish_id`, `dish_type_id`);
--> statement-breakpoint
CREATE TABLE `orders` (
  `id` text PRIMARY KEY NOT NULL,
  `family_id` text NOT NULL REFERENCES `families`(`id`),
  `member_id` text NOT NULL REFERENCES `members`(`id`),
  `order_date` text NOT NULL,
  `meal_type` text NOT NULL CHECK (`meal_type` IN ('breakfast', 'lunch', 'dinner')),
  `status` text NOT NULL CHECK (`status` IN ('PENDING', 'PLACED')),
  `locked` integer DEFAULT 0 NOT NULL CHECK (`locked` IN (0, 1)),
  `meal_result` text CHECK (`meal_result` IN ('EATEN', 'UNEATEN')),
  `meal_result_note` text,
  `meal_result_at` text,
  `meal_result_by` text REFERENCES `members`(`id`),
  `note` text DEFAULT '' NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `submitted_at` text,
  `last_modified_at` text NOT NULL,
  `last_modified_by` text REFERENCES `members`(`id`),
  `cancelled_at` text,
  `cancel_reason` text,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  UNIQUE(`family_id`, `order_date`, `meal_type`)
);
--> statement-breakpoint
CREATE INDEX `orders_family_date_idx` ON `orders` (`family_id`, `order_date`);
--> statement-breakpoint
CREATE INDEX `orders_family_status_idx` ON `orders` (`family_id`, `status`);
--> statement-breakpoint
CREATE INDEX `orders_lock_scan_idx` ON `orders` (`status`, `locked`, `order_date`);
--> statement-breakpoint
CREATE TABLE `order_items` (
  `id` text PRIMARY KEY NOT NULL,
  `order_id` text NOT NULL REFERENCES `orders`(`id`),
  `dish_id` text REFERENCES `dishes`(`id`),
  `quantity` integer NOT NULL,
  `selected_options_json` text DEFAULT '[]' NOT NULL,
  `snapshot_json` text NOT NULL,
  `display_order` integer DEFAULT 0 NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `order_items_order_idx` ON `order_items` (`order_id`);
--> statement-breakpoint
CREATE TABLE `order_status_logs` (
  `id` text PRIMARY KEY NOT NULL,
  `order_id` text NOT NULL REFERENCES `orders`(`id`),
  `actor_member_id` text NOT NULL REFERENCES `members`(`id`),
  `event` text NOT NULL CHECK (`event` IN ('SUBMIT', 'MODIFY', 'CANCEL', 'LOCK', 'MEAL_RESULT')),
  `from_value` text,
  `to_value` text,
  `reason` text DEFAULT '' NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `order_status_logs_order_created_idx` ON `order_status_logs` (`order_id`, `created_at`);
--> statement-breakpoint
CREATE TABLE `meal_reviews` (
  `id` text PRIMARY KEY NOT NULL,
  `order_id` text NOT NULL REFERENCES `orders`(`id`),
  `member_id` text NOT NULL REFERENCES `members`(`id`),
  `taste_score` integer NOT NULL CHECK (`taste_score` BETWEEN 1 AND 5),
  `satiety` text NOT NULL CHECK (`satiety` IN ('INSUFFICIENT', 'JUST_RIGHT', 'TOO_FULL')),
  `eat_again` integer NOT NULL CHECK (`eat_again` IN (0, 1)),
  `comment` text DEFAULT '' NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  UNIQUE(`order_id`)
);
--> statement-breakpoint
CREATE INDEX `meal_reviews_member_idx` ON `meal_reviews` (`member_id`);
--> statement-breakpoint
CREATE TABLE `notifications` (
  `id` text PRIMARY KEY NOT NULL,
  `family_id` text NOT NULL REFERENCES `families`(`id`),
  `recipient_member_id` text NOT NULL REFERENCES `members`(`id`),
  `type` text NOT NULL,
  `title` text NOT NULL,
  `body` text NOT NULL,
  `entity_type` text,
  `entity_id` text,
  `dedupe_key` text NOT NULL,
  `read_at` text,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe_uq` ON `notifications` (`dedupe_key`);
--> statement-breakpoint
CREATE INDEX `notifications_recipient_read_idx` ON `notifications` (`recipient_member_id`, `read_at`);
--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
  `id` text PRIMARY KEY NOT NULL,
  `member_id` text NOT NULL REFERENCES `members`(`id`),
  `key` text NOT NULL,
  `request_hash` text NOT NULL,
  `response_status` integer NOT NULL,
  `response_json` text NOT NULL,
  `expires_at` text NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  `updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  UNIQUE(`member_id`, `key`)
);
--> statement-breakpoint
CREATE INDEX `idempotency_expiry_idx` ON `idempotency_keys` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `audit_logs` (
  `id` text PRIMARY KEY NOT NULL,
  `family_id` text NOT NULL REFERENCES `families`(`id`),
  `actor_member_id` text NOT NULL REFERENCES `members`(`id`),
  `action` text NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `summary_json` text DEFAULT '{}' NOT NULL,
  `request_id` text NOT NULL,
  `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_logs_family_created_idx` ON `audit_logs` (`family_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `audit_logs_entity_idx` ON `audit_logs` (`entity_type`, `entity_id`);
