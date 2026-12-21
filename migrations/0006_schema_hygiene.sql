DROP TABLE IF EXISTS `daily_habit_tracker`;--> statement-breakpoint
DROP TABLE IF EXISTS `user_key`;--> statement-breakpoint
DROP INDEX IF EXISTS `idx_quest_answers_instance`;--> statement-breakpoint
CREATE INDEX `idx_contacts_created_at` ON `contacts` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_email_verification_user` ON `email_verification_token` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_email_verification_expires` ON `email_verification_token` (`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_habit_user_archived` ON `habit` (`user_id`,`is_archived`);--> statement-breakpoint
CREATE INDEX `idx_habit_completion_user_date` ON `habit_completion` (`user_id`,`completed_at`);--> statement-breakpoint
CREATE INDEX `idx_password_reset_user` ON `password_reset_token` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_password_reset_expires` ON `password_reset_token` (`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_session_user` ON `session` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_session_expires` ON `session` (`expires_at`);