ALTER TABLE `timeline_results` ADD `reporting_state` enum('removed','not_submitted');--> statement-breakpoint
ALTER TABLE `timeline_results` ADD `reporting_checked_at` datetime;