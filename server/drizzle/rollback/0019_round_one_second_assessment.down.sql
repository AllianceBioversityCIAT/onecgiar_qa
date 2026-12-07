-- Manual down script for 0019_round_one_second_assessment (changes/round-one-second-assessment, NFR-2).
-- Applied by a human, never by drizzle-kit or by an agent. Run it only on a
-- database where 0019 was applied, take a backup first, and run it WITHOUT
-- `--force` so the first failing statement stops the script.
--
-- LOSSY: it drops the further-assessment flag and the first-end record
-- (`first_ended_*`, `first_end_outcome`) of every assessment that has them.
--
-- VALID ONLY WHILE NO ROW USES THE NEW VALUES: the last statement narrows
-- `assessment_audit_events.action` and FAILS while any row holds `flag_set`,
-- `flag_clear`, `first_end` or `validate_first`. Delete or move those rows
-- consciously first; this script does not do it for you. Order: the CHECK, the
-- foreign key, the five columns, then the four enum values.
--
-- AFTER a rollback, delete the `0019` row from drizzle's `__drizzle_migrations`
-- table, or drizzle will not re-apply `0019`.
ALTER TABLE `result_assessments` DROP CONSTRAINT `chk_result_assessments_first_end`;--> statement-breakpoint
ALTER TABLE `result_assessments` DROP FOREIGN KEY `result_assessments_first_ended_by_users_id_fk`;--> statement-breakpoint
ALTER TABLE `result_assessments` DROP COLUMN `first_end_outcome`;--> statement-breakpoint
ALTER TABLE `result_assessments` DROP COLUMN `first_ended_as_admin`;--> statement-breakpoint
ALTER TABLE `result_assessments` DROP COLUMN `first_ended_at`;--> statement-breakpoint
ALTER TABLE `result_assessments` DROP COLUMN `first_ended_by`;--> statement-breakpoint
ALTER TABLE `result_assessments` DROP COLUMN `further_assessment`;--> statement-breakpoint
ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action` enum('validate','unvalidate','check_all','uncheck_all','comment_add','comment_withdraw','quick_comment_save','end_quality_assessed','end_returned','release_sent','release_refused','decision_set','decision_clear','comment_delete','end_escalated') NOT NULL;
