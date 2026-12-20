DROP INDEX IF EXISTS `idx_daily_tracker_user_habit_date`;--> statement-breakpoint
DROP INDEX IF EXISTS `idx_quest_questions_instance`;--> statement-breakpoint
CREATE UNIQUE INDEX `unique_quest_question_number` ON `quest_questions` (`quest_instance_id`,`question_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_creature_user` ON `creature` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_creature_equipment_slot` ON `creature_equipment` (`creature_id`,`slot`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_habit_category_user_name` ON `habit_category` (`user_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_habit_streak_habit` ON `habit_streak` (`habit_id`);