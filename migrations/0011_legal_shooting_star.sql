CREATE TABLE `boss_encounter` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`week_start` text NOT NULL,
	`boss_key` text NOT NULL,
	`story_intro` text NOT NULL,
	`story_win` text NOT NULL,
	`story_loss` text NOT NULL,
	`story_source` text DEFAULT 'fallback' NOT NULL,
	`total_planned_hits` integer NOT NULL,
	`boss_health` integer NOT NULL,
	`boss_health_max` integer NOT NULL,
	`hearts` integer NOT NULL,
	`hearts_max` integer NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`ended_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_boss_encounter_user_status` ON `boss_encounter` (`user_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_boss_encounter_user_week` ON `boss_encounter` (`user_id`,`week_start`);--> statement-breakpoint
CREATE TABLE `boss_encounter_day` (
	`id` text PRIMARY KEY NOT NULL,
	`encounter_id` text NOT NULL,
	`day` text NOT NULL,
	`planned_habit_ids` text NOT NULL,
	`planned_hits` integer NOT NULL,
	`actual_hits` integer DEFAULT 0 NOT NULL,
	`settled` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`encounter_id`) REFERENCES `boss_encounter`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unique_boss_encounter_day` ON `boss_encounter_day` (`encounter_id`,`day`);