CREATE TABLE `step_two_moves` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`timeline_id` int unsigned NOT NULL,
	`cells` json NOT NULL,
	`counts` json NOT NULL,
	`moved_by` int unsigned NOT NULL,
	`moved_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`request_id` varchar(64),
	CONSTRAINT `step_two_moves_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `timeline_results` ADD `moved_to_step_two_at` datetime;--> statement-breakpoint
ALTER TABLE `timeline_results` ADD `step_two_move_id` int unsigned;--> statement-breakpoint
ALTER TABLE `step_two_moves` ADD CONSTRAINT `step_two_moves_timeline_id_timelines_id_fk` FOREIGN KEY (`timeline_id`) REFERENCES `timelines`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `step_two_moves` ADD CONSTRAINT `step_two_moves_moved_by_users_id_fk` FOREIGN KEY (`moved_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_step_two_moves_timeline_moved` ON `step_two_moves` (`timeline_id`,`moved_at`);--> statement-breakpoint
ALTER TABLE `timeline_results` ADD CONSTRAINT `timeline_results_step_two_move_id_step_two_moves_id_fk` FOREIGN KEY (`step_two_move_id`) REFERENCES `step_two_moves`(`id`) ON DELETE no action ON UPDATE no action;