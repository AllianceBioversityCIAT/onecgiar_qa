ALTER TABLE `ai_suggestion_usage` DROP INDEX `uq_ai_usage_once`, ADD CONSTRAINT `uq_ai_usage_once` UNIQUE(`suggestion_id`,`timeline_result_id`,`step_position`,`dedupe_action`,`role_code`);
