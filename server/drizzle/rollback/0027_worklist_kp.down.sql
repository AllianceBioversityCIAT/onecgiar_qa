-- Manual down script for 0027_worklist_kp (changes/worklist-kp-type-melia, KPM-NFR-3).
-- Applied by a human, never by drizzle-kit or by an agent. Run it only on a
-- database where 0027 was applied, take a backup first, and run it WITHOUT
-- `--force` so the first failing statement stops the script.
--
-- LOSSY: it drops `timeline_results.kp_type`, `kp_type_key` and `kp_is_melia`
-- (the KP type a result was loaded with, its key, and whether it is MELIA).
-- The memberships stay; they just stop carrying the type, and the worklist
-- loses the KP type filter and the MELIA flag. ROLL THE CODE BACK FIRST: the
-- version that reads or writes any of the three fails once they are gone. The
-- version before it does not touch them and keeps working.
--
-- AFTER a rollback, delete the `0027` row from drizzle's `__drizzle_migrations`
-- table, or drizzle will not re-apply `0027`.
ALTER TABLE `timeline_results` DROP COLUMN `kp_type`;
ALTER TABLE `timeline_results` DROP COLUMN `kp_type_key`;
ALTER TABLE `timeline_results` DROP COLUMN `kp_is_melia`;
