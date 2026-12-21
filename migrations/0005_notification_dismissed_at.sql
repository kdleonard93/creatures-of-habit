ALTER TABLE `notification` ADD `dismissed_at` text;--> statement-breakpoint
CREATE INDEX `idx_notification_user_dismissed` ON `notification` (`user_id`,`dismissed_at`);