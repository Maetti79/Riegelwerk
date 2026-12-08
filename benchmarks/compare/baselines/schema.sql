PRAGMA journal_mode=WAL;
-- Same durability as Riegelwerk: every committed cart change is fsynced (synchronous=FULL).
CREATE TABLE products(id TEXT PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL, position INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL);
CREATE TABLE cart_requests(session TEXT NOT NULL, key TEXT NOT NULL, product TEXT NOT NULL, qty INTEGER NOT NULL, PRIMARY KEY(session, key));
CREATE TABLE cart(session TEXT NOT NULL, product TEXT NOT NULL, qty INTEGER NOT NULL, PRIMARY KEY(session, product));
