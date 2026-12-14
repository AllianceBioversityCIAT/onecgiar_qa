-- Manual down script for 0024_move_ahead_early_step_two (changes/move-ahead-early-step-two, MAS-NFR-3).
-- Applied by a human, never by drizzle-kit or by an agent. Run it only on a
-- database where 0024 was applied, take a backup first, and run it WITHOUT
-- `--force` so the first failing statement stops the script.
--
-- LOSSY: it drops the two marks on `timeline_results` (`moved_to_step_two_at`,
-- `step_two_move_id`) and the whole `step_two_moves` table (who moved which
-- cells, when, and the counts). The memberships stay; they just stop being
-- marked as moved early. ROLL THE CODE BACK FIRST: the version that reads or
-- writes either column or the table fails once they are gone. The version
-- before it does not touch them and keeps working.
--
-- Order matters: the foreign key goes first, then the columns, then the table
-- they pointed at.
--
-- AFTER a rollback, delete the `0024` row from drizzle's `__drizzle_migrations`
-- table, or drizzle will not re-apply `0024`.
ALTER TABLE `timeline_results` DROP FOREIGN KEY `timeline_results_step_two_move_id_step_two_moves_id_fk`;
ALTER TABLE `timeline_results` DROP COLUMN `step_two_move_id`;
ALTER TABLE `timeline_results` DROP COLUMN `moved_to_step_two_at`;
DROP TABLE `step_two_moves`;
