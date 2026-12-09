-- Manual down script for 0019_round_one_shared_assessment (changes/round-one-shared-assessment NFR-6).
-- Applied by a human, never by drizzle-kit or by an agent. Run it only on a
-- database where 0019 was applied, take a backup first, and run it WITHOUT
-- `--force` so the first failing statement stops the script.
--
-- LOSSY: it drops `timeline_step_jobs` and `assessment_reviewers` with every row
-- they hold (who assessed and signed off, which step jobs ran), and drops the
-- columns `result_assessments.ended_by_system`,
-- `timeline_results.round_one_unfinished_at` and
-- `timeline_results.round_one_unreviewed_keys`.
--
-- IT FAILS while a row still uses a value added by 0019. Pre-checks, each must
-- return 0; delete or move those rows consciously first, this script does not:
--
--   SELECT COUNT(*) FROM `result_assessments` WHERE `ended_by_system` = 1;
--   SELECT COUNT(*) FROM `assessment_audit_events` WHERE `actor_id` IS NULL;
--   SELECT COUNT(*) FROM `assessment_audit_events` WHERE `action` IN ('signoff','close_quality_assessed','close_returned','release_as_is','flag_set','flag_clear','first_end','validate_first');
--   SELECT COUNT(*) FROM `timeline_results` WHERE `end_reason` = 'not_finished';
--
-- The first statement is a guard: it refuses a system end before anything
-- changes. The three MODIFY statements after it refuse the other rows. The
-- script is not re-runnable after a partial failure.
--
-- On a database that also holds the superseded 0019 (qatest), the audit rows
-- written by that branch (`flag_set`, `first_end`, `validate_first`) make the
-- action MODIFY fail: delete them first, or leave qatest on its own cleanup.
--
-- AFTER a rollback, delete the `0019_round_one_shared_assessment` row from
-- drizzle's `__drizzle_migrations` table, or drizzle will not re-apply it.
ALTER TABLE `result_assessments` ADD CONSTRAINT `chk_result_assessments_no_system_end` CHECK (`ended_by_system` = 0);--> statement-breakpoint
ALTER TABLE `assessment_audit_events` MODIFY COLUMN `actor_id` int unsigned NOT NULL;--> statement-breakpoint
ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action` enum('validate','unvalidate','check_all','uncheck_all','comment_add','comment_withdraw','quick_comment_save','end_quality_assessed','end_returned','release_sent','release_refused','decision_set','decision_clear','comment_delete','end_escalated') NOT NULL;--> statement-breakpoint
ALTER TABLE `timeline_results` MODIFY COLUMN `end_reason` enum('timeline_closed','released_qaed','released_not_qaed','returned');--> statement-breakpoint
DROP TABLE `timeline_step_jobs`;--> statement-breakpoint
DROP TABLE `assessment_reviewers`;--> statement-breakpoint
ALTER TABLE `timeline_results` DROP COLUMN `round_one_unreviewed_keys`;--> statement-breakpoint
ALTER TABLE `timeline_results` DROP COLUMN `round_one_unfinished_at`;--> statement-breakpoint
ALTER TABLE `result_assessments` DROP CONSTRAINT `chk_result_assessments_finished`;--> statement-breakpoint
ALTER TABLE `result_assessments` DROP CONSTRAINT `chk_result_assessments_no_system_end`;--> statement-breakpoint
ALTER TABLE `result_assessments` DROP COLUMN `ended_by_system`;--> statement-breakpoint
ALTER TABLE `result_assessments` ADD CONSTRAINT `chk_result_assessments_finished` CHECK ((`status` = 'pending' AND `finished_at` IS NULL AND `finished_by` IS NULL) OR (`status` <> 'pending' AND `finished_at` IS NOT NULL AND `finished_by` IS NOT NULL));
