-- changes/reopen-step-one (design 5), regenerated as 0029 on top of staging's chain (0023-0028).
-- The first version of this migration was 0022 and it is already applied on TEST (via dev).
-- Its journal timestamp is older than staging's 0023-0028, so drizzle's migrator, which only runs
-- migrations newer than the last applied one, would skip it on staging and PROD. This file has a
-- newer timestamp and the same end effect, and it is safe to run twice: on TEST, where every
-- object below already exists, it changes nothing; on PROD it creates them.
-- MySQL 8 has no ADD COLUMN / ADD INDEX / ADD CONSTRAINT IF NOT EXISTS, so each such statement is
-- guarded by a check in information_schema: SET @ddl picks the statement or 'DO 0', then PREPARE /
-- EXECUTE / DEALLOCATE run it. Drizzle sends every breakpoint chunk as its own query on one
-- connection (no multipleStatements), so each chunk holds exactly one statement and no chunk is
-- empty or only a comment. Tables use CREATE TABLE IF NOT EXISTS; the MODIFY COLUMN of an enum
-- is skipped once the column already has the new value.
-- The statements are in the seven-step order of the design, not in drizzle-kit's generated order. The plain index (step 3) comes before the old unique key is dropped (step 7): uq_assessment_releases_assessment is the only index behind the assessment_id FK (P-17), so dropping it first would be refused.
-- 1. Two new tables. timeline_reopens first, because assessment_relocks and assessment_releases reference it.
CREATE TABLE IF NOT EXISTS `timeline_reopens` (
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
);--> statement-breakpoint
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'timeline_reopens' AND CONSTRAINT_NAME = 'timeline_reopens_timeline_id_timelines_id_fk' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'DO 0', 'ALTER TABLE `timeline_reopens` ADD CONSTRAINT `timeline_reopens_timeline_id_timelines_id_fk` FOREIGN KEY (`timeline_id`) REFERENCES `timelines`(`id`) ON DELETE no action ON UPDATE no action'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'timeline_reopens' AND CONSTRAINT_NAME = 'timeline_reopens_actor_id_users_id_fk' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'DO 0', 'ALTER TABLE `timeline_reopens` ADD CONSTRAINT `timeline_reopens_actor_id_users_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'timeline_reopens' AND INDEX_NAME = 'idx_timeline_reopens_timeline'), 'DO 0', 'CREATE INDEX `idx_timeline_reopens_timeline` ON `timeline_reopens` (`timeline_id`,`id`)'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `assessment_relocks` (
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
);--> statement-breakpoint
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_relocks' AND CONSTRAINT_NAME = 'assessment_relocks_reopen_id_timeline_reopens_id_fk' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'DO 0', 'ALTER TABLE `assessment_relocks` ADD CONSTRAINT `assessment_relocks_reopen_id_timeline_reopens_id_fk` FOREIGN KEY (`reopen_id`) REFERENCES `timeline_reopens`(`id`) ON DELETE no action ON UPDATE no action'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_relocks' AND INDEX_NAME = 'idx_assessment_relocks_result_status'), 'DO 0', 'CREATE INDEX `idx_assessment_relocks_result_status` ON `assessment_relocks` (`timeline_result_id`,`status`)'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
-- 2. The two audit enums gain their new value.
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'timeline_audit_events' AND COLUMN_NAME = 'action' AND COLUMN_TYPE LIKE '%''reopen_step_one''%'), 'DO 0', 'ALTER TABLE `timeline_audit_events` MODIFY COLUMN `action` enum(''update'',''load_start'',''load_end'',''reopen_step_one'') NOT NULL'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_audit_events' AND COLUMN_NAME = 'action' AND COLUMN_TYPE LIKE '%''reopen''%'), 'DO 0', 'ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action` enum(''validate'',''unvalidate'',''check_all'',''uncheck_all'',''comment_add'',''comment_withdraw'',''quick_comment_save'',''end_quality_assessed'',''end_returned'',''release_sent'',''release_refused'',''decision_set'',''decision_clear'',''comment_delete'',''end_escalated'',''signoff'',''close_quality_assessed'',''close_returned'',''release_as_is'',''flag_set'',''flag_clear'',''first_end'',''validate_first'',''reopen'') NOT NULL'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
-- 3. A plain index under the assessment_id FK, so the unique key can go in step 7.
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_releases' AND INDEX_NAME = 'ix_assessment_releases_assessment'), 'DO 0', 'CREATE INDEX `ix_assessment_releases_assessment` ON `assessment_releases` (`assessment_id`)'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
-- 4. The cancelled status, the reopen link and superseded_at.
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_releases' AND COLUMN_NAME = 'status' AND COLUMN_TYPE LIKE '%''cancelled''%'), 'DO 0', 'ALTER TABLE `assessment_releases` MODIFY COLUMN `status` enum(''pending'',''sent'',''refused'',''cancelled'') NOT NULL DEFAULT ''pending'''));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_releases' AND COLUMN_NAME = 'reopen_id'), 'DO 0', 'ALTER TABLE `assessment_releases` ADD `reopen_id` bigint unsigned'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_releases' AND COLUMN_NAME = 'superseded_at'), 'DO 0', 'ALTER TABLE `assessment_releases` ADD `superseded_at` datetime'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_releases' AND CONSTRAINT_NAME = 'fk_assessment_releases_reopen' AND CONSTRAINT_TYPE = 'FOREIGN KEY'), 'DO 0', 'ALTER TABLE `assessment_releases` ADD CONSTRAINT `fk_assessment_releases_reopen` FOREIGN KEY (`reopen_id`) REFERENCES `timeline_reopens`(`id`) ON DELETE no action ON UPDATE no action'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
-- 5. live_key: the assessment id while the release is live, NULL once cancelled or superseded (DD-7).
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_releases' AND COLUMN_NAME = 'live_key'), 'DO 0', 'ALTER TABLE `assessment_releases` ADD `live_key` bigint unsigned GENERATED ALWAYS AS (IF(`status` = ''cancelled'' OR `superseded_at` IS NOT NULL, NULL, `assessment_id`)) STORED'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
-- 6. One live release per assessment.
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_releases' AND INDEX_NAME = 'uq_assessment_releases_live'), 'DO 0', 'ALTER TABLE `assessment_releases` ADD CONSTRAINT `uq_assessment_releases_live` UNIQUE(`live_key`)'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;--> statement-breakpoint
-- 7. The old one-release-per-assessment unique key goes last (only if it is still there).
SET @ddl := (SELECT IF(EXISTS(SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessment_releases' AND INDEX_NAME = 'uq_assessment_releases_assessment'), 'ALTER TABLE `assessment_releases` DROP INDEX `uq_assessment_releases_assessment`', 'DO 0'));--> statement-breakpoint
PREPARE ddl_stmt FROM @ddl;--> statement-breakpoint
EXECUTE ddl_stmt;--> statement-breakpoint
DEALLOCATE PREPARE ddl_stmt;