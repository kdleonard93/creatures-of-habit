CREATE TABLE `user_milestone` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`milestone_key` text NOT NULL,
	`unlocked_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unique_user_milestone_key` ON `user_milestone` (`user_id`,`milestone_key`);--> statement-breakpoint
ALTER TABLE `user` ADD `active_days` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `user` ADD `last_active_date` text;--> statement-breakpoint
UPDATE `user`
SET
	`active_days` = (
		SELECT COUNT(DISTINCT `habit_completion`.`completed_at`)
		FROM `habit_completion`
		WHERE `habit_completion`.`user_id` = `user`.`id`
	),
	`last_active_date` = (
		SELECT MAX(`habit_completion`.`completed_at`)
		FROM `habit_completion`
		WHERE `habit_completion`.`user_id` = `user`.`id`
	);