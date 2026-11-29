CREATE TABLE `publication_group_items` (
	`group_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`label` text NOT NULL,
	`revision` integer NOT NULL,
	`state` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`reason` text,
	`field_path` text,
	`blocker` text,
	PRIMARY KEY(`group_id`, `entry_id`),
	FOREIGN KEY (`group_id`) REFERENCES `publication_groups`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "publication_item_state_check" CHECK("publication_group_items"."state" in ('pending','published','current','failed')),
	CONSTRAINT "publication_item_revision_check" CHECK("publication_group_items"."revision" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `publication_items_order_idx` ON `publication_group_items` (`group_id`,`ordinal`);--> statement-breakpoint
CREATE INDEX `publication_items_work_idx` ON `publication_group_items` (`group_id`,`state`,`ordinal`);--> statement-breakpoint
CREATE TABLE `publication_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`model_key` text NOT NULL,
	`request_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`created_at` integer NOT NULL,
	`due_at` integer NOT NULL,
	`generation` integer DEFAULT 0 NOT NULL,
	`closed_at` integer,
	`receipt_json` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `publication_groups_key_idx` ON `publication_groups` (`actor_id`,`request_key`);--> statement-breakpoint
CREATE INDEX `publication_groups_due_idx` ON `publication_groups` (`due_at`,`id`) WHERE "publication_groups"."closed_at" is null;--> statement-breakpoint
CREATE INDEX `publication_groups_expiry_idx` ON `publication_groups` (`closed_at`) WHERE "publication_groups"."closed_at" is not null;