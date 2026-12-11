-- changes/reopen-step-one (design 5): the statements are in the seven-step order of the design, not in drizzle-kit's generated order. The plain index (step 3) comes before the old unique key is dropped (step 7): uq_assessment_releases_assessment is the only index behind the assessment_id FK (P-17), so dropping it first would be refused.
-- 1. Two new tables. timeline_reopens first, because assessment_relocks and assessment_releases reference it.
CREATE TABLE `timeline_reopens` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`timeline_id` int unsigned NOT NULL,
	`actor_id` int unsigned NOT NULL,
	`old_closes_at` datetime NOT NULL,
	`new_closes_at` datetime NOT NULL,
	`old_step2_opens_at` datetime NOT NULL,
	`new_step2_opens_at` datetime NOT NULL,
	`counts` json NOT NULL,
	`settled_counts` json,
	`settled_at` datetime,
	`request_id` varchar(64),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `timeline_reopens_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `timeline_reopens` ADD CONSTRAINT `timeline_reopens_timeline_id_timelines_id_fk` FOREIGN KEY (`timeline_id`) REFERENCES `timelines`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `timeline_reopens` ADD CONSTRAINT `timeline_reopens_actor_id_users_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_timeline_reopens_timeline` ON `timeline_reopens` (`timeline_id`,`id`);--> statement-breakpoint
CREATE TABLE `assessment_relocks` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`reopen_id` bigint unsigned NOT NULL,
	`timeline_result_id` bigint unsigned NOT NULL,
	`result_id` int unsigned NOT NULL,
	`phase_year` smallint unsigned NOT NULL,
	`status` enum('pending','taken','not_taken','superseded') NOT NULL DEFAULT 'pending',
	`attempts` tinyint unsigned NOT NULL DEFAULT 0,
	`lease_until` datetime,
	`reason` varchar(32),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`answered_at` datetime,
	`changes_checked_at` datetime,
	CONSTRAINT `assessment_relocks_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_assessment_relocks_reopen_result` UNIQUE(`reopen_id`,`timeline_result_id`)
);
--> statement-breakpoint
ALTER TABLE `assessment_relocks` ADD CONSTRAINT `assessment_relocks_reopen_id_timeline_reopens_id_fk` FOREIGN KEY (`reopen_id`) REFERENCES `timeline_reopens`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_assessment_relocks_result_status` ON `assessment_relocks` (`timeline_result_id`,`status`);--> statement-breakpoint
-- 2. The two audit enums gain their new value.
ALTER TABLE `timeline_audit_events` MODIFY COLUMN `action` enum('update','load_start','load_end','reopen_step_one') NOT NULL;--> statement-breakpoint
ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action` enum('validate','unvalidate','check_all','uncheck_all','comment_add','comment_withdraw','quick_comment_save','end_quality_assessed','end_returned','release_sent','release_refused','decision_set','decision_clear','comment_delete','end_escalated','signoff','close_quality_assessed','close_returned','release_as_is','flag_set','flag_clear','first_end','validate_first','reopen') NOT NULL;--> statement-breakpoint
-- 3. A plain index under the assessment_id FK, so the unique key can go in step 7.
CREATE INDEX `ix_assessment_releases_assessment` ON `assessment_releases` (`assessment_id`);--> statement-breakpoint
-- 4. The cancelled status, the reopen link and superseded_at.
ALTER TABLE `assessment_releases` MODIFY COLUMN `status` enum('pending','sent','refused','cancelled') NOT NULL DEFAULT 'pending';--> statement-breakpoint
ALTER TABLE `assessment_releases` ADD `reopen_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `assessment_releases` ADD `superseded_at` datetime;--> statement-breakpoint
ALTER TABLE `assessment_releases` ADD CONSTRAINT `fk_assessment_releases_reopen` FOREIGN KEY (`reopen_id`) REFERENCES `timeline_reopens`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- 5. live_key: the assessment id while the release is live, NULL once cancelled or superseded (DD-7).
ALTER TABLE `assessment_releases` ADD `live_key` bigint unsigned GENERATED ALWAYS AS (IF(`status` = 'cancelled' OR `superseded_at` IS NOT NULL, NULL, `assessment_id`)) STORED;--> statement-breakpoint
-- 6. One live release per assessment.
ALTER TABLE `assessment_releases` ADD CONSTRAINT `uq_assessment_releases_live` UNIQUE(`live_key`);--> statement-breakpoint
-- 7. The old one-release-per-assessment unique key goes last.
ALTER TABLE `assessment_releases` DROP INDEX `uq_assessment_releases_assessment`;
