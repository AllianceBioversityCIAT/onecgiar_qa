CREATE TABLE `review_presence` (
	`membership_id` bigint unsigned NOT NULL,
	`user_id` int unsigned NOT NULL,
	`as_admin` boolean NOT NULL,
	`arrived_at` datetime NOT NULL,
	`seen_at` datetime NOT NULL,
	CONSTRAINT `review_presence_membership_id_user_id_pk` PRIMARY KEY(`membership_id`,`user_id`)
);
--> statement-breakpoint
ALTER TABLE `review_presence` ADD CONSTRAINT `review_presence_membership_id_timeline_results_id_fk` FOREIGN KEY (`membership_id`) REFERENCES `timeline_results`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `review_presence` ADD CONSTRAINT `review_presence_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_review_presence_seen` ON `review_presence` (`seen_at`);