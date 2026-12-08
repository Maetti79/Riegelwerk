CREATE TABLE shop_password_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  email_key TEXT NOT NULL UNIQUE,
  sealed_email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  recovery_hash TEXT,
  generation INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE shop_password_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  account TEXT NOT NULL REFERENCES shop_password_accounts(id) ON DELETE CASCADE,
  generation INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX shop_password_sessions_account ON shop_password_sessions(account);
--> statement-breakpoint
CREATE INDEX shop_password_sessions_expiry ON shop_password_sessions(expires);
--> statement-breakpoint
CREATE TABLE shop_password_resets (
  token_hash TEXT PRIMARY KEY NOT NULL,
  account TEXT NOT NULL REFERENCES shop_password_accounts(id) ON DELETE CASCADE,
  generation INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX shop_password_resets_account ON shop_password_resets(account);
--> statement-breakpoint
CREATE INDEX shop_password_resets_expiry ON shop_password_resets(expires);
--> statement-breakpoint
CREATE TABLE shop_password_limits (
  bucket TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX shop_password_limits_expiry ON shop_password_limits(expires);
