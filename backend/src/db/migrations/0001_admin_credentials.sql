ALTER TABLE `members` ADD `username` text;--> statement-breakpoint
ALTER TABLE `members` ADD `password_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `members_username_uq` ON `members` (`username`);
