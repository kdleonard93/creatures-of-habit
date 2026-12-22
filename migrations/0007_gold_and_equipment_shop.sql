ALTER TABLE `creature` ADD `gold` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `creature_equipment` ADD `acquired_at` text;--> statement-breakpoint
DELETE FROM `creature_equipment`
WHERE `id` NOT IN (
	SELECT `id` FROM (
		SELECT `id`,
			ROW_NUMBER() OVER (
				PARTITION BY `creature_id`, `item_id`
				ORDER BY `equipped` DESC, `rowid` ASC
			) AS rn
		FROM `creature_equipment`
	)
	WHERE rn = 1
);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_creature_equipment_item` ON `creature_equipment` (`creature_id`,`item_id`);
