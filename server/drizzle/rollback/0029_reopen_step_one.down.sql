-- Manual down script for 0029_reopen_step_one (changes/reopen-step-one NFR-6, design 5).
-- Applied by a human, never by drizzle-kit or by an agent. Run it only on a
-- database where 0029 was applied, take a backup first, and run it WITHOUT
-- `--force` so the first failing statement stops the script.
--
-- SAFE ONLY BEFORE THE FIRST REOPEN. After a reopen, the release history holds
-- two rows for one assessment and the old unique key cannot be restored. It
-- fails, on purpose, in these three cases. Pre-checks, each must return 0;
-- fix those rows consciously first, this script does not:
--
--   -- an assessment with two release rows (step 1 below re-creates the unique key)
--   SELECT COUNT(*) FROM (SELECT `assessment_id` FROM `assessment_releases` GROUP BY `assessment_id` HAVING COUNT(*) > 1) `t`;
--   -- a cancelled release (step 4 removes the value from the status enum)
--   SELECT COUNT(*) FROM `assessment_releases` WHERE `status` = 'cancelled';
--   -- an audit row with a new action (step 6 removes the value from the enums)
--   SELECT COUNT(*) FROM `timeline_audit_events` WHERE `action` = 'reopen_step_one';
--   SELECT COUNT(*) FROM `assessment_audit_events` WHERE `action` = 'reopen';
--
-- LOSSY: it drops `assessment_relocks` and `timeline_reopens` with every row
-- they hold, and the columns `assessment_releases.reopen_id`, `superseded_at`
-- and `live_key`. The script is not re-runnable after a partial failure.
--
-- The seven steps are the reverse of the up script (design 5).
--
-- AFTER a rollback, delete the `0029_reopen_step_one` row from drizzle's
-- `__drizzle_migrations` table, or drizzle will not re-apply it. On TEST the same
-- change was first applied under the number 0022 (regenerated as 0029
-- on top of staging's chain): delete that row too, if the table still has it.
-- 1. Restore the one-release-per-assessment unique key.
ALTER TABLE `assessment_releases` ADD CONSTRAINT `uq_assessment_releases_assessment` UNIQUE(`assessment_id`);--> statement-breakpoint
-- 2. Drop the live unique key and the generated column.
ALTER TABLE `assessment_releases` DROP INDEX `uq_assessment_releases_live`;--> statement-breakpoint
ALTER TABLE `assessment_releases` DROP COLUMN `live_key`;--> statement-breakpoint
-- 3. Drop the reopen FK, then reopen_id and superseded_at.
ALTER TABLE `assessment_releases` DROP FOREIGN KEY `fk_assessment_releases_reopen`;--> statement-breakpoint
ALTER TABLE `assessment_releases` DROP COLUMN `reopen_id`;--> statement-breakpoint
ALTER TABLE `assessment_releases` DROP COLUMN `superseded_at`;--> statement-breakpoint
-- 4. Remove `cancelled` from the status enum.
ALTER TABLE `assessment_releases` MODIFY COLUMN `status` enum('pending','sent','refused') NOT NULL DEFAULT 'pending';--> statement-breakpoint
-- 5. Drop the plain index.
DROP INDEX `ix_assessment_releases_assessment` ON `assessment_releases`;--> statement-breakpoint
-- 6. Remove the two audit enum values.
ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action` enum('validate','unvalidate','check_all','uncheck_all','comment_add','comment_withdraw','quick_comment_save','end_quality_assessed','end_returned','release_sent','release_refused','decision_set','decision_clear','comment_delete','end_escalated','signoff','close_quality_assessed','close_returned','release_as_is','flag_set','flag_clear','first_end','validate_first') NOT NULL;--> statement-breakpoint
ALTER TABLE `timeline_audit_events` MODIFY COLUMN `action` enum('update','load_start','load_end') NOT NULL;--> statement-breakpoint
-- 7. Drop the two new tables, assessment_relocks first.
DROP TABLE `assessment_relocks`;--> statement-breakpoint
DROP TABLE `timeline_reopens`;
