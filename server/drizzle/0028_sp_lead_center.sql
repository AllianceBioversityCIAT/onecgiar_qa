ALTER TABLE `timeline_results` ADD `lead_center_id` varchar(32) COLLATE utf8mb4_0900_ai_ci;--> statement-breakpoint
ALTER TABLE `timeline_results` ADD `lead_center_label` varchar(255) COLLATE utf8mb4_0900_ai_ci;--> statement-breakpoint
ALTER TABLE `timeline_results` ADD `lead_center_read_at` datetime;