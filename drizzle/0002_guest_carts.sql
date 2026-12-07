ALTER TABLE carts ADD COLUMN touched integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE carts ADD COLUMN source text;
--> statement-breakpoint
UPDATE carts SET touched=unixepoch() WHERE id GLOB 'g:*';
--> statement-breakpoint
CREATE INDEX cart_guest_age ON carts(touched,id) WHERE id GLOB 'g:*';
--> statement-breakpoint
CREATE INDEX cart_source ON carts(source) WHERE source IS NOT NULL;
--> statement-breakpoint
INSERT INTO settings(id,data) VALUES('guestQuotaSecret',json_quote(lower(hex(randomblob(32)))));
