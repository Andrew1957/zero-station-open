CREATE TABLE `squad_links` (
	`id` text PRIMARY KEY NOT NULL,
	`room` text NOT NULL,
	`ticket` text NOT NULL,
	`expires` integer NOT NULL,
	`offer` text,
	`answer` text,
	`to_host` text,
	`to_peer` text,
	`host_seq` integer DEFAULT 0 NOT NULL,
	`peer_seq` integer DEFAULT 0 NOT NULL,
	`departed` integer DEFAULT 0 NOT NULL,
	`reason` text,
	FOREIGN KEY (`room`) REFERENCES `squad_rooms`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `links_in_room` ON `squad_links` (`room`,`expires`);--> statement-breakpoint
CREATE TABLE `squad_quota` (
	`bucket` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `quota_expiry` ON `squad_quota` (`expires`);--> statement-breakpoint
CREATE TABLE `squad_rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `room_expiry` ON `squad_rooms` (`expires`);