CREATE TABLE `assessment_reviewers` (
	`assessment_id` bigint unsigned NOT NULL,
	`user_id` int unsigned NOT NULL,
	`as_admin` boolean NOT NULL DEFAULT false,
	`first_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`last_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`last_change_at` datetime,
	`signed_at` datetime,
	CONSTRAINT `assessment_reviewers_assessment_id_user_id_pk` PRIMARY KEY(`assessment_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `timeline_step_jobs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`timeline_id` int unsigned NOT NULL,
	`step_position` tinyint unsigned NOT NULL,
	`job` enum('reminder','close') NOT NULL,
	`done_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`counts` json NOT NULL,
	CONSTRAINT `timeline_step_jobs_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_timeline_step_jobs_step_job` UNIQUE(`timeline_id`,`step_position`,`job`)
);
--> statement-breakpoint
ALTER TABLE `result_assessments` DROP CONSTRAINT `chk_result_assessments_finished`;--> statement-breakpoint
ALTER TABLE `timeline_results` MODIFY COLUMN `end_reason` enum('timeline_closed','released_qaed','released_not_qaed','returned','not_finished');--> statement-breakpoint
ALTER TABLE `assessment_audit_events` MODIFY COLUMN `actor_id` int unsigned;--> statement-breakpoint
ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action` enum('validate','unvalidate','check_all','uncheck_all','comment_add','comment_withdraw','quick_comment_save','end_quality_assessed','end_returned','release_sent','release_refused','decision_set','decision_clear','comment_delete','end_escalated','signoff','close_quality_assessed','close_returned','release_as_is','flag_set','flag_clear','first_end','validate_first') NOT NULL;--> statement-breakpoint
ALTER TABLE `timeline_results` ADD `round_one_unfinished_at` datetime;--> statement-breakpoint
ALTER TABLE `timeline_results` ADD `round_one_unreviewed_keys` json;--> statement-breakpoint
ALTER TABLE `result_assessments` ADD `ended_by_system` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `assessment_reviewers` ADD CONSTRAINT `assessment_reviewers_assessment_id_result_assessments_id_fk` FOREIGN KEY (`assessment_id`) REFERENCES `result_assessments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assessment_reviewers` ADD CONSTRAINT `assessment_reviewers_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `timeline_step_jobs` ADD CONSTRAINT `timeline_step_jobs_timeline_id_timelines_id_fk` FOREIGN KEY (`timeline_id`) REFERENCES `timelines`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_assessment_reviewers_assessment_first` ON `assessment_reviewers` (`assessment_id`,`first_at`);--> statement-breakpoint
ALTER TABLE `result_assessments` ADD CONSTRAINT `chk_result_assessments_finished` CHECK ((`status` = 'pending' AND `finished_at` IS NULL AND `finished_by` IS NULL AND `ended_by_system` = 0) OR (`status` <> 'pending' AND `finished_at` IS NOT NULL AND ((`finished_by` IS NOT NULL AND `ended_by_system` = 0) OR (`finished_by` IS NULL AND `ended_by_system` = 1))));--> statement-breakpoint
-- Backfill (design 7.10). One row per round-1 step-1 assessment and audit actor, over exactly the round-1 write actions. first_at and last_at are the min and max created_at, and last_change_at is the max (every backfilled action is a change). signed_at is finished_at for the finished_by of the assessment. as_admin is 1 only for a finished_by with finished_as_admin = 1. The new enum values and the nullable actor_id above come first.
INSERT INTO `assessment_reviewers` (`assessment_id`, `user_id`, `as_admin`, `first_at`, `last_at`, `last_change_at`, `signed_at`)
SELECT `ra`.`id`,
	`e`.`actor_id`,
	MAX(CASE WHEN `ra`.`finished_by` = `e`.`actor_id` AND `ra`.`finished_as_admin` = 1 THEN 1 ELSE 0 END),
	MIN(`e`.`created_at`),
	MAX(`e`.`created_at`),
	MAX(`e`.`created_at`),
	MAX(CASE WHEN `ra`.`finished_by` = `e`.`actor_id` THEN `ra`.`finished_at` END)
FROM `assessment_audit_events` `e`
JOIN `result_assessments` `ra` ON `ra`.`id` = `e`.`assessment_id`
JOIN `timeline_results` `tr` ON `tr`.`id` = `ra`.`timeline_result_id`
WHERE `ra`.`step_position` = 1
	AND `tr`.`entry_round` = 1
	AND `e`.`actor_id` IS NOT NULL
	AND `e`.`action` IN ('validate','unvalidate','check_all','uncheck_all','comment_add','comment_withdraw','quick_comment_save')
GROUP BY `ra`.`id`, `e`.`actor_id`;
--> statement-breakpoint
-- Backfill, finisher with no write row (design 7.10). One row for each round-1 step-1 ended assessment whose finished_by wrote nothing and so has no row from the statement above: first_at, last_at and signed_at are finished_at, last_change_at is NULL (they wrote nothing), as_admin is finished_as_admin. NOT EXISTS keeps it off the primary key (assessment_id, user_id) for a finisher who also wrote.
INSERT INTO `assessment_reviewers` (`assessment_id`, `user_id`, `as_admin`, `first_at`, `last_at`, `last_change_at`, `signed_at`)
SELECT `ra`.`id`,
	`ra`.`finished_by`,
	`ra`.`finished_as_admin`,
	`ra`.`finished_at`,
	`ra`.`finished_at`,
	NULL,
	`ra`.`finished_at`
FROM `result_assessments` `ra`
JOIN `timeline_results` `tr` ON `tr`.`id` = `ra`.`timeline_result_id`
WHERE `ra`.`step_position` = 1
	AND `tr`.`entry_round` = 1
	AND `ra`.`finished_by` IS NOT NULL
	AND NOT EXISTS (
		SELECT 1 FROM `assessment_reviewers` `r`
		WHERE `r`.`assessment_id` = `ra`.`id` AND `r`.`user_id` = `ra`.`finished_by`
	);
