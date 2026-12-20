ALTER TABLE `notification` ADD `dedupe_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `notification_dedupe_key_unique` ON `notification` (`dedupe_key`);