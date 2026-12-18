CREATE TABLE `entry_publication_schedules` (
	`entry_id` text PRIMARY KEY NOT NULL,
	`schedule_id` text NOT NULL,
	`version` text NOT NULL,
	`scheduler_id` text NOT NULL,
	`requested_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`operation` text NOT NULL,
	`actor_id` text NOT NULL,
	`request_key` text NOT NULL,
	`input_digest` text NOT NULL,
	`state` text NOT NULL,
	`process_at` integer,
	`notify_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`lease_generation` integer DEFAULT 0 NOT NULL,
	`lease_until` integer,
	`completed_at` integer,
	`revision` integer,
	`target_version` integer,
	`reason` text,
	FOREIGN KEY (`entry_id`) REFERENCES `content_entries`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "schedule_identity" CHECK(typeof("entry_publication_schedules"."entry_id") = 'text' and length(trim("entry_publication_schedules"."entry_id")) > 0 and typeof("entry_publication_schedules"."schedule_id") = 'text' and length(trim("entry_publication_schedules"."schedule_id")) > 0 and typeof("entry_publication_schedules"."version") = 'text' and length(trim("entry_publication_schedules"."version")) > 0 and typeof("entry_publication_schedules"."scheduler_id") = 'text' and length(trim("entry_publication_schedules"."scheduler_id")) > 0 and typeof("entry_publication_schedules"."actor_id") = 'text' and length(trim("entry_publication_schedules"."actor_id")) > 0 and typeof("entry_publication_schedules"."request_key") = 'text' and length(trim("entry_publication_schedules"."request_key")) > 0 and typeof("entry_publication_schedules"."input_digest") = 'text' and length(trim("entry_publication_schedules"."input_digest")) > 0),
	CONSTRAINT "schedule_command" CHECK(case when "entry_publication_schedules"."state" = 'cancelled' and "entry_publication_schedules"."reason" = 'manual'
    then "entry_publication_schedules"."operation" = 'cancel' else "entry_publication_schedules"."operation" = 'schedule' and "entry_publication_schedules"."actor_id" = "entry_publication_schedules"."scheduler_id" end),
	CONSTRAINT "schedule_bounds" CHECK((typeof("entry_publication_schedules"."requested_at") = 'integer' and "entry_publication_schedules"."requested_at" between 0 and 9007199254740991) and (typeof("entry_publication_schedules"."created_at") = 'integer' and "entry_publication_schedules"."created_at" between 0 and 9007199254740991) and (typeof("entry_publication_schedules"."updated_at") = 'integer' and "entry_publication_schedules"."updated_at" between 0 and 9007199254740991)
    and "entry_publication_schedules"."updated_at" >= "entry_publication_schedules"."created_at" and (typeof("entry_publication_schedules"."attempts") = 'integer' and "entry_publication_schedules"."attempts" between 0 and 9007199254740991) and (typeof("entry_publication_schedules"."lease_generation") = 'integer' and "entry_publication_schedules"."lease_generation" between 0 and 9007199254740991)),
	CONSTRAINT "schedule_work" CHECK(case when "entry_publication_schedules"."state" = 'pending' then
    (typeof("entry_publication_schedules"."process_at") = 'integer' and "entry_publication_schedules"."process_at" between 0 and 9007199254740991) and (typeof("entry_publication_schedules"."notify_at") = 'integer' and "entry_publication_schedules"."notify_at" between 0 and 9007199254740991) and ("entry_publication_schedules"."lease_until" is null or (typeof("entry_publication_schedules"."lease_until") = 'integer' and "entry_publication_schedules"."lease_until" between 0 and 9007199254740991))
    and "entry_publication_schedules"."completed_at" is null
    else "entry_publication_schedules"."process_at" is null and "entry_publication_schedules"."notify_at" is null and "entry_publication_schedules"."lease_until" is null
    and (typeof("entry_publication_schedules"."completed_at") = 'integer' and "entry_publication_schedules"."completed_at" between 0 and 9007199254740991) and "entry_publication_schedules"."completed_at" between "entry_publication_schedules"."created_at" and "entry_publication_schedules"."updated_at" end),
	CONSTRAINT "schedule_outcome" CHECK(case
    when "entry_publication_schedules"."state" = 'pending' then "entry_publication_schedules"."revision" is null and "entry_publication_schedules"."target_version" is null and "entry_publication_schedules"."reason" is null
    when "entry_publication_schedules"."state" in ('published','current') then "entry_publication_schedules"."reason" is null and "entry_publication_schedules"."completed_at" >= "entry_publication_schedules"."requested_at"
      and (typeof("entry_publication_schedules"."revision") = 'integer' and "entry_publication_schedules"."revision" between 0 and 9007199254740991) and "entry_publication_schedules"."revision" > 0
      and case when "entry_publication_schedules"."state" = 'published' then (typeof("entry_publication_schedules"."target_version") = 'integer' and "entry_publication_schedules"."target_version" between 0 and 9007199254740991) and "entry_publication_schedules"."target_version" > 0 else "entry_publication_schedules"."target_version" is null end
    when "entry_publication_schedules"."state" in ('failed','cancelled') then "entry_publication_schedules"."revision" is null and "entry_publication_schedules"."target_version" is null and "entry_publication_schedules"."reason" is not null
      and case when "entry_publication_schedules"."state" = 'failed' then "entry_publication_schedules"."reason" in ('authority_lost', 'invalid_draft', 'route_conflict', 'dependency_unavailable', 'attempts_exhausted')
        else "entry_publication_schedules"."reason" in ('manual', 'published', 'unpublished', 'trashed') end
    else 0 end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `schedule_id_idx` ON `entry_publication_schedules` (`schedule_id`);--> statement-breakpoint
CREATE INDEX `schedule_processing_idx` ON `entry_publication_schedules` (`process_at`,`schedule_id`) WHERE "entry_publication_schedules"."state" = 'pending';--> statement-breakpoint
CREATE INDEX `schedule_notification_idx` ON `entry_publication_schedules` (`notify_at`,`schedule_id`) WHERE "entry_publication_schedules"."state" = 'pending';--> statement-breakpoint
CREATE INDEX `schedule_requested_idx` ON `entry_publication_schedules` (`requested_at`,`schedule_id`) WHERE "entry_publication_schedules"."state" = 'pending';--> statement-breakpoint
CREATE INDEX `schedule_completed_idx` ON `entry_publication_schedules` (`completed_at`,`schedule_id`) WHERE "entry_publication_schedules"."completed_at" is not null;