DROP INDEX IF EXISTS `idx_daily_tracker_user_habit_date`;--> statement-breakpoint
DROP INDEX IF EXISTS `idx_quest_questions_instance`;--> statement-breakpoint
CREATE UNIQUE INDEX `unique_quest_question_number` ON `quest_questions` (`quest_instance_id`,`question_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_creature_user` ON `creature` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_creature_equipment_slot` ON `creature_equipment` (`creature_id`,`slot`) WHERE "creature_equipment"."equipped" = 1;--> statement-breakpoint
UPDATE `habit`
SET `category_id` = (
	SELECT keeper.`id`
	FROM `habit_category` AS dup
	JOIN `habit_category` AS keeper
		ON keeper.`user_id` = dup.`user_id`
		AND keeper.`name` = dup.`name`
	WHERE dup.`id` = `habit`.`category_id`
	ORDER BY keeper.`is_default` DESC, keeper.`created_at` ASC, keeper.`id` ASC
	LIMIT 1
)
WHERE `category_id` IN (
	SELECT c.`id`
	FROM `habit_category` AS c
	WHERE c.`id` != (
		SELECT k.`id`
		FROM `habit_category` AS k
		WHERE k.`user_id` = c.`user_id` AND k.`name` = c.`name`
		ORDER BY k.`is_default` DESC, k.`created_at` ASC, k.`id` ASC
		LIMIT 1
	)
);--> statement-breakpoint
DELETE FROM `habit_category`
WHERE `id` != (
	SELECT k.`id`
	FROM `habit_category` AS k
	WHERE k.`user_id` = `habit_category`.`user_id` AND k.`name` = `habit_category`.`name`
	ORDER BY k.`is_default` DESC, k.`created_at` ASC, k.`id` ASC
	LIMIT 1
);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_habit_category_user_name` ON `habit_category` (`user_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_habit_streak_habit` ON `habit_streak` (`habit_id`);