ALTER TABLE `habit` ADD `reminder_time` text;--> statement-breakpoint
CREATE INDEX `idx_habit_reminder_time` ON `habit` (`reminder_time`) WHERE "habit"."reminder_time" IS NOT NULL;