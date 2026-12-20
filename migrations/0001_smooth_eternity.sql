ALTER TABLE `quest_instances` ADD `quest_date` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `quest_instances` SET `quest_date` = COALESCE(date(`created_at`), substr(`created_at`, 1, 10)) WHERE `quest_date` = '';--> statement-breakpoint
CREATE UNIQUE INDEX `unique_user_quest_date` ON `quest_instances` (`user_id`,`quest_date`);--> statement-breakpoint
ALTER TABLE `quest_questions` ADD `choice_a_outcome` text;--> statement-breakpoint
ALTER TABLE `quest_questions` ADD `choice_b_outcome` text;