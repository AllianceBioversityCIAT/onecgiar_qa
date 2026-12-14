-- Manual down script for 0022_move_ahead_early (changes/move-ahead-early, MAE-NFR-4).
-- Applied by a human, never by drizzle-kit or by an agent. Run it only on a
-- database where 0022 was applied, take a backup first, and run it WITHOUT
-- `--force` so the first failing statement stops the script.
--
-- LOSSY: it drops `timeline_loads.early_cells` (which cells an early move was
-- started for) and `timeline_results.moved_early_at` (which round-2 memberships
-- an early move created, and when). The memberships and loads stay; they just
-- stop being marked as early. ROLL THE CODE BACK FIRST: the version that reads
-- or writes either column fails once it is gone. The version before it does not
-- touch them and keeps working.
--
-- AFTER a rollback, delete the `0022` row from drizzle's `__drizzle_migrations`
-- table, or drizzle will not re-apply `0022`.
ALTER TABLE `timeline_loads` DROP COLUMN `early_cells`;
ALTER TABLE `timeline_results` DROP COLUMN `moved_early_at`;
