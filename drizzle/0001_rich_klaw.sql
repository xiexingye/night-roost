CREATE TABLE `play_opens` (
	`day` integer NOT NULL,
	`source_key` text NOT NULL,
	`viewer_key` text NOT NULL,
	PRIMARY KEY(`day`, `source_key`, `viewer_key`)
);
--> statement-breakpoint
ALTER TABLE `library_entries` ADD `tags` text DEFAULT '[]' NOT NULL;