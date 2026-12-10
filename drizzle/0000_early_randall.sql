CREATE TABLE `library_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`platform` text NOT NULL,
	`video_id` text NOT NULL,
	`part` integer DEFAULT 1 NOT NULL,
	`title` text NOT NULL,
	`creator` text DEFAULT '' NOT NULL,
	`category` text DEFAULT '未分类' NOT NULL,
	`duration` text DEFAULT '' NOT NULL,
	`access` text DEFAULT 'unknown' NOT NULL,
	`visibility` text DEFAULT 'private' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "library_entries_platform" CHECK("library_entries"."platform" in ('bilibili', 'youtube')),
	CONSTRAINT "library_entries_part" CHECK("library_entries"."part" >= 1 and ("library_entries"."platform" = 'bilibili' or "library_entries"."part" = 1)),
	CONSTRAINT "library_entries_access" CHECK("library_entries"."access" in ('unknown', 'free', 'preview', 'paid')),
	CONSTRAINT "library_entries_visibility" CHECK("library_entries"."visibility" in ('private', 'public'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `library_entries_source` ON `library_entries` (`platform`,`video_id`,`part`);--> statement-breakpoint
CREATE INDEX `library_entries_visibility_created` ON `library_entries` (`visibility`,`created_at`);