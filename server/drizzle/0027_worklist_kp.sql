ALTER TABLE `timeline_results` ADD `kp_type` varchar(255) COLLATE utf8mb4_bin;--> statement-breakpoint
ALTER TABLE `timeline_results` ADD `kp_type_key` varchar(64) COLLATE utf8mb4_bin;--> statement-breakpoint
ALTER TABLE `timeline_results` ADD `kp_is_melia` boolean;