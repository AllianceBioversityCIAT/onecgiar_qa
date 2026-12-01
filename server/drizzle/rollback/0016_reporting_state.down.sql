-- Manual down script for 0016_reporting_state (escalation/round-2-live-result-list, LRL-NFR-4).
-- Applied by a human, never by drizzle-kit or by an agent. Run it only on a
-- database where 0016 was applied, take a backup first, and run it WITHOUT
-- `--force` so the first failing statement stops the script.
--
-- LOSSY: it drops the stored Reporting state of each returned membership and
-- the time of its last check. Nothing else reads them; the next check
-- (round-2 load or periodic timer) writes them again after a re-apply.
--
-- AFTER a rollback, delete the `0016` row from drizzle's `__drizzle_migrations`
-- table, or drizzle will not re-apply `0016`.
ALTER TABLE `timeline_results` DROP COLUMN `reporting_checked_at`;--> statement-breakpoint
ALTER TABLE `timeline_results` DROP COLUMN `reporting_state`;
