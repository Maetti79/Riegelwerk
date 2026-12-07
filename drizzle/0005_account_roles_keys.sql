CREATE TABLE shop_roles(account TEXT PRIMARY KEY NOT NULL, admin INTEGER NOT NULL DEFAULT 0, bootstrap INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE UNIQUE INDEX shop_first_admin ON shop_roles(bootstrap) WHERE bootstrap=1;
--> statement-breakpoint
CREATE TABLE shop_authenticators(id TEXT PRIMARY KEY NOT NULL,account TEXT NOT NULL, public_key TEXT NOT NULL,counter INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX shop_authenticators_account ON shop_authenticators(account);
--> statement-breakpoint
CREATE TABLE shop_key_challenges(ticket TEXT PRIMARY KEY NOT NULL,account TEXT NOT NULL,kind TEXT NOT NULL,challenge TEXT NOT NULL,expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX shop_key_challenges_account ON shop_key_challenges(account,expires);
--> statement-breakpoint
CREATE TABLE shop_key_sessions(token TEXT PRIMARY KEY NOT NULL,account TEXT NOT NULL,expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX shop_key_sessions_expire ON shop_key_sessions(expires);
