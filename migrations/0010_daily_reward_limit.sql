ALTER TABLE `user` ADD `reward_date` text;--> statement-breakpoint
ALTER TABLE `user` ADD `rewarded_completions` integer DEFAULT 0 NOT NULL;