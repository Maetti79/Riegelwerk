CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`scope` text NOT NULL,
	`name` text NOT NULL,
	`payload` text NOT NULL,
	`dedupe` text,
	`due` integer NOT NULL,
	`state` text NOT NULL,
	`attempt` integer NOT NULL,
	`token` text,
	`lease_until` integer,
	`result` text,
	`error` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_dedupe` ON `jobs` (`scope`,`name`,`dedupe`);--> statement-breakpoint
CREATE INDEX `jobs_due` ON `jobs` (`scope`,`state`,`due`);