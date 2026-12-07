CREATE TABLE shop_demo_vouchers(
  account TEXT NOT NULL,
  currency TEXT NOT NULL CONSTRAINT demo_currency CHECK(currency IN ('EUR','USD')),
  remaining INTEGER NOT NULL CONSTRAINT demo_balance CHECK(remaining BETWEEN 0 AND 10000),
  PRIMARY KEY(account,currency)
);
--> statement-breakpoint
CREATE TABLE shop_addresses(account TEXT PRIMARY KEY NOT NULL, sealed TEXT NOT NULL);
