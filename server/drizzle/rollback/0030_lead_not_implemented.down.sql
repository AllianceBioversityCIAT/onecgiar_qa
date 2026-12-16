-- Manual down script for 0030_lead_not_implemented (changes/lead-not-implemented-highlight LNI-NFR-1, design 5).
-- Applied by a human, never by drizzle-kit or by an agent. Run it only on a
-- database where 0030 was applied, take a backup first, and run it WITHOUT
-- `--force` so the first failing statement stops the script.
--
-- SAFE ONLY BEFORE THE FIRST `not_implemented`. The three statements below
-- narrow an enum, and MySQL refuses to do that while a row still holds the
-- removed value (or, with a non-strict sql_mode, silently turns it into ''). It
-- fails, on purpose, in these cases. Pre-checks, each must return 0; fix those
-- rows consciously first, this script does not:
--
--   -- a Lead decision of the removed kind
--   SELECT COUNT(*) FROM `comment_decisions` WHERE `decision` = 'not_implemented';
--   -- a comment in the removed state
--   SELECT COUNT(*) FROM `assessment_comments` WHERE `state` = 'not_implemented';
--   -- a comment event that moved to the removed state, and one that moved from it
--   SELECT COUNT(*) FROM `comment_events` WHERE `to_state` = 'not_implemented';
--   SELECT COUNT(*) FROM `comment_events` WHERE `from_state` = 'not_implemented';
--
-- LOSSY: once a Lead has flagged a comment as not implemented, the rollback
-- cannot keep that fact. Clearing the rows above (deleting the decisions and
-- events, or moving the comments to another state) erases the highlight and the
-- PPU cases it opened, and the audit trail of them. Releasing code that no
-- longer knows the value while such rows exist breaks the review page.
-- `from_state` stays nullable and `to_state` stays NOT NULL, as in 0030.
--
-- AFTER a rollback, delete the `0030_lead_not_implemented` row from drizzle's
-- `__drizzle_migrations` table, or drizzle will not re-apply it.
-- 1. Remove `not_implemented` from the comment state enum, as 0029 left it (11 members).
ALTER TABLE `assessment_comments` MODIFY COLUMN `state` enum('open','withdrawn','clarification_requested','accepted','accepted_with_comment','disagreed','escalated','tpb_sided_program','tpb_sided_assessor','done','lead_sided_program') NOT NULL DEFAULT 'open';--> statement-breakpoint
-- 2. The same list on both event columns: `from_state` nullable, `to_state` NOT NULL.
ALTER TABLE `comment_events` MODIFY COLUMN `from_state` enum('open','withdrawn','clarification_requested','accepted','accepted_with_comment','disagreed','escalated','tpb_sided_program','tpb_sided_assessor','done','lead_sided_program');--> statement-breakpoint
ALTER TABLE `comment_events` MODIFY COLUMN `to_state` enum('open','withdrawn','clarification_requested','accepted','accepted_with_comment','disagreed','escalated','tpb_sided_program','tpb_sided_assessor','done','lead_sided_program') NOT NULL;--> statement-breakpoint
-- 3. Remove `not_implemented` from the decision enum, as 0029 left it (5 members).
ALTER TABLE `comment_decisions` MODIFY COLUMN `decision` enum('agree_program','escalate','tpb_agree_program','tpb_agree_assessor','ppu_done') NOT NULL;
