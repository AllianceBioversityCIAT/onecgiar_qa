-- Manual down script for 0028_sp_lead_center (changes/sp-view-filters-export, SVF-NFR-3).
-- Applied by a human, never by drizzle-kit or by an agent. Run it only on a
-- database where 0028 was applied, take a backup first, and run it WITHOUT
-- `--force` so the first failing statement stops the script.
--
-- LOSSY: it drops `timeline_results.lead_center_id`, `lead_center_label` and
-- `lead_center_read_at` (the lead center each membership copied from its
-- snapshot, and when it was read). Nothing else reads them, and the load and the
-- startup backfill fill them again from the snapshots. ROLL THE CODE BACK
-- FIRST: the version that reads or writes any of them fails once they are gone.
-- The version before it does not touch them and keeps working.
--
-- AFTER a rollback, delete the `0028` row from drizzle's `__drizzle_migrations`
-- table, or drizzle will not re-apply `0028`.
ALTER TABLE `timeline_results` DROP COLUMN `lead_center_id`;
ALTER TABLE `timeline_results` DROP COLUMN `lead_center_label`;
ALTER TABLE `timeline_results` DROP COLUMN `lead_center_read_at`;
