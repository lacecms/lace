CREATE TABLE `entry_trash_state` (
	`singleton_key` integer PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	CONSTRAINT "entry_trash_state_singleton_check" CHECK("entry_trash_state"."singleton_key" = 1),
	CONSTRAINT "entry_trash_state_version_check" CHECK(typeof("entry_trash_state"."version") = 'integer' and "entry_trash_state"."version" between 0 and 9007199254740991)
);
--> statement-breakpoint
INSERT INTO `entry_trash_state` (`singleton_key`, `version`) VALUES (1, 0);--> statement-breakpoint
CREATE TABLE `entry_trash_review_items` (
	`review_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`model_key` text NOT NULL,
	`title` text NOT NULL,
	`revision` integer NOT NULL,
	`published_snapshot_id` text,
	`impact_json` text,
	PRIMARY KEY(`review_id`, `entry_id`),
	FOREIGN KEY (`review_id`) REFERENCES `entry_trash_reviews`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "entry_trash_review_items_revision_check" CHECK("entry_trash_review_items"."revision" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entry_trash_review_items_order_idx` ON `entry_trash_review_items` (`review_id`,`ordinal`);--> statement-breakpoint
CREATE TABLE `entry_trash_review_sources` (
	`review_id` text NOT NULL,
	`target_entry_id` text NOT NULL,
	`source_entry_id` text NOT NULL,
	`snapshot_id` text NOT NULL,
	`kind` text NOT NULL,
	`phase` text NOT NULL,
	`locations_hash` text NOT NULL,
	`usage_count` integer NOT NULL,
	`delivered_count` integer NOT NULL,
	PRIMARY KEY(`review_id`, `target_entry_id`, `kind`, `source_entry_id`, `phase`),
	FOREIGN KEY (`review_id`,`target_entry_id`) REFERENCES `entry_trash_review_items`(`review_id`,`entry_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "entry_trash_review_sources_kind_check" CHECK("entry_trash_review_sources"."kind" in ('typed-reference','url-link')),
	CONSTRAINT "entry_trash_review_sources_phase_check" CHECK("entry_trash_review_sources"."phase" in ('draft','published')),
	CONSTRAINT "entry_trash_review_sources_counts_check" CHECK("entry_trash_review_sources"."usage_count" > 0 and "entry_trash_review_sources"."delivered_count" between 0 and "entry_trash_review_sources"."usage_count")
);
--> statement-breakpoint
CREATE TABLE `entry_trash_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`model_key` text,
	`total` integer NOT NULL,
	`graph_revision` integer,
	`membership_version` integer,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "entry_trash_reviews_expiry_check" CHECK("entry_trash_reviews"."expires_at" > "entry_trash_reviews"."created_at"),
	CONSTRAINT "entry_trash_reviews_scope_check" CHECK(("entry_trash_reviews"."action" = 'move' and "entry_trash_reviews"."model_key" is not null and "entry_trash_reviews"."graph_revision" is not null
          and "entry_trash_reviews"."membership_version" is null and "entry_trash_reviews"."total" between 1 and 100)
        or ("entry_trash_reviews"."action" in ('restore','purge') and "entry_trash_reviews"."model_key" is null and "entry_trash_reviews"."graph_revision" is null
          and "entry_trash_reviews"."membership_version" is null and "entry_trash_reviews"."total" between 1 and 100)
        or ("entry_trash_reviews"."action" = 'empty' and "entry_trash_reviews"."model_key" is null and "entry_trash_reviews"."graph_revision" is null
          and "entry_trash_reviews"."membership_version" is not null and "entry_trash_reviews"."total" >= 0))
);
--> statement-breakpoint
CREATE INDEX `entry_trash_reviews_expiry_idx` ON `entry_trash_reviews` (`expires_at`,`id`);--> statement-breakpoint
CREATE TABLE `entry_trash_group_items` (
	`group_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`model_key` text NOT NULL,
	`title` text NOT NULL,
	`revision` integer NOT NULL,
	`move_sequence` integer,
	`state` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`reason` text,
	`warnings_json` text,
	`removed_public_version` integer,
	PRIMARY KEY(`group_id`, `entry_id`),
	FOREIGN KEY (`group_id`) REFERENCES `entry_trash_groups`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "entry_trash_group_items_state_check" CHECK("entry_trash_group_items"."state" in ('pending','moved','restored','purged','skipped','failed')),
	CONSTRAINT "entry_trash_group_items_revision_check" CHECK("entry_trash_group_items"."revision" > 0),
	CONSTRAINT "entry_trash_group_items_result_check" CHECK(("entry_trash_group_items"."reason" is not null) = ("entry_trash_group_items"."state" = 'failed')
        and ("entry_trash_group_items"."warnings_json" is null or "entry_trash_group_items"."state" = 'restored')
        and ("entry_trash_group_items"."removed_public_version" is null or ("entry_trash_group_items"."state" = 'moved' and "entry_trash_group_items"."removed_public_version" > 0)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entry_trash_group_items_order_idx` ON `entry_trash_group_items` (`group_id`,`ordinal`);--> statement-breakpoint
CREATE INDEX `entry_trash_group_items_work_idx` ON `entry_trash_group_items` (`group_id`,`state`,`ordinal`);--> statement-breakpoint
CREATE TABLE `entry_trash_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`review_id` text,
	`action` text NOT NULL,
	`request_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`total` integer NOT NULL,
	`graph_revision` integer,
	`sequence_ceiling` integer,
	`sequence_cursor` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`due_at` integer NOT NULL,
	`generation` integer DEFAULT 0 NOT NULL,
	`closed_at` integer,
	`receipt_json` text,
	FOREIGN KEY (`review_id`) REFERENCES `entry_trash_reviews`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "entry_trash_groups_review_check" CHECK(("entry_trash_groups"."closed_at" is null and "entry_trash_groups"."review_id" is not null)
        or ("entry_trash_groups"."closed_at" is not null and "entry_trash_groups"."review_id" is null)),
	CONSTRAINT "entry_trash_groups_scope_check" CHECK(("entry_trash_groups"."action" = 'move' and "entry_trash_groups"."graph_revision" is not null and "entry_trash_groups"."sequence_ceiling" is null
          and "entry_trash_groups"."sequence_cursor" = 0 and "entry_trash_groups"."total" between 1 and 100)
        or ("entry_trash_groups"."action" in ('restore','purge') and "entry_trash_groups"."graph_revision" is null and "entry_trash_groups"."sequence_ceiling" is null
          and "entry_trash_groups"."sequence_cursor" = 0 and "entry_trash_groups"."total" between 1 and 100)
        or ("entry_trash_groups"."action" = 'empty' and "entry_trash_groups"."graph_revision" is null and "entry_trash_groups"."sequence_ceiling" is not null
          and "entry_trash_groups"."sequence_cursor" between 0 and "entry_trash_groups"."sequence_ceiling" and "entry_trash_groups"."total" > 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entry_trash_groups_key_idx` ON `entry_trash_groups` (`actor_id`,`request_key`);--> statement-breakpoint
CREATE INDEX `entry_trash_groups_review_idx` ON `entry_trash_groups` (`review_id`);--> statement-breakpoint
CREATE INDEX `entry_trash_groups_due_idx` ON `entry_trash_groups` (`due_at`,`id`) WHERE "entry_trash_groups"."closed_at" is null;--> statement-breakpoint
CREATE INDEX `entry_trash_groups_expiry_idx` ON `entry_trash_groups` (`closed_at`,`id`) WHERE "entry_trash_groups"."closed_at" is not null;--> statement-breakpoint
-- SQLite enforces this row check on the added column. Keep the existing table
-- so D1 never drops or cascades any of the foreign-key dependents.
ALTER TABLE `content_entries` ADD COLUMN `deleted_at` integer;--> statement-breakpoint
ALTER TABLE `content_entries` ADD COLUMN `deleted_by` text;--> statement-breakpoint
ALTER TABLE `content_entries` ADD COLUMN `purge_at` integer;--> statement-breakpoint
ALTER TABLE `content_entries` ADD COLUMN `trash_sequence` integer
	CONSTRAINT "content_entries_trash_state_check" CHECK(("deleted_at" is null and "deleted_by" is null and "purge_at" is null and "trash_sequence" is null)
        or (typeof("deleted_at") = 'integer' and "deleted_by" is not null
          and typeof("trash_sequence") = 'integer' and "trash_sequence" between 1 and 9007199254740991
          and "draft_snapshot_id" is not null and "published_snapshot_id" is null and "singleton_key" is null
          and ("purge_at" is null or (typeof("purge_at") = 'integer' and "purge_at" > "deleted_at"))));--> statement-breakpoint
CREATE INDEX `content_entries_active_list_idx` ON `content_entries` (`model_key`,`updated_at`,`id`) WHERE "content_entries"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX `content_entries_trash_list_idx` ON `content_entries` (`deleted_at`,`id`) WHERE "content_entries"."deleted_at" is not null;--> statement-breakpoint
CREATE INDEX `content_entries_trash_model_list_idx` ON `content_entries` (`model_key`,`deleted_at`,`id`) WHERE "content_entries"."deleted_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `content_entries_trash_sequence_idx` ON `content_entries` (`trash_sequence`) WHERE "content_entries"."trash_sequence" is not null;--> statement-breakpoint
CREATE INDEX `content_entries_trash_due_idx` ON `content_entries` (`purge_at`,`id`) WHERE "content_entries"."deleted_at" is not null and "content_entries"."purge_at" is not null;
