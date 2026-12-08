import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, uniqueIndex, index, primaryKey, check } from "drizzle-orm/sqlite-core";
const records = (name: string) => sqliteTable(name, {id: text("id").primaryKey(), data: text("data").notNull()});
export const products=records("products");
export const settings=records("settings");
export const profiles=records("profiles");
export const carts=sqliteTable("carts", {id:text("id").primaryKey(),data:text("data").notNull().default("{}"),version:integer("version").notNull().default(0),touched:integer("touched").notNull().default(0),source:text("source")}, t=>[
  index("cart_guest_age").on(t.touched,t.id).where(sql.raw("id GLOB 'g:*'")),
  index("cart_source").on(t.source).where(sql.raw("source IS NOT NULL"))
]);
export const orders=sqliteTable("orders",{id:text("id").primaryKey(),customer:text("customer").notNull(),request_key:text("request_key").notNull(),data:text("data").notNull(),status:text("status").notNull(),created:text("created").notNull()},t=>[uniqueIndex("orders_request").on(t.customer,t.request_key),index("orders_customer").on(t.customer,t.created)]);
export const jobs=sqliteTable('jobs', {
  id:text('id').primaryKey(), scope:text('scope').notNull(), name:text('name').notNull(), payload:text('payload').notNull(),
  dedupe:text('dedupe'), due:integer('due').notNull(), state:text('state').notNull(), attempt:integer('attempt').notNull(),
  token:text('token'), lease_until:integer('lease_until'), result:text('result'), error:text('error')
}, t=>[uniqueIndex('jobs_dedupe').on(t.scope,t.name,t.dedupe),index('jobs_due').on(t.scope,t.state,t.due)]);
export const shopRoles=sqliteTable("shop_roles",{account:text("account").primaryKey(),admin:integer("admin").notNull().default(0),bootstrap:integer("bootstrap").notNull().default(0)},t=>[uniqueIndex("shop_first_admin").on(t.bootstrap).where(sql.raw("bootstrap=1"))]);
export const shopAuthenticators=sqliteTable("shop_authenticators",{id:text("id").primaryKey(),account:text("account").notNull(),publicKey:text("public_key").notNull(),counter:integer("counter").notNull()},t=>[index("shop_authenticators_account").on(t.account)]);
export const shopKeyChallenges=sqliteTable("shop_key_challenges",{ticket:text("ticket").primaryKey(),account:text("account").notNull(),kind:text("kind").notNull(),challenge:text("challenge").notNull(),expires:integer("expires").notNull()},t=>[index("shop_key_challenges_account").on(t.account,t.expires)]);
export const shopKeySessions=sqliteTable("shop_key_sessions",{token:text("token").primaryKey(),account:text("account").notNull(),expires:integer("expires").notNull()},t=>[index("shop_key_sessions_expire").on(t.expires)]);
export const demoVouchers=sqliteTable("shop_demo_vouchers",{account:text("account").notNull(),currency:text("currency").notNull(),remaining:integer("remaining").notNull()},t=>[
  primaryKey({columns:[t.account,t.currency]}),check("demo_currency",sql.raw("currency IN ('EUR','USD')")),check("demo_balance",sql.raw("remaining BETWEEN 0 AND 10000"))
]);
export const shopAddresses=sqliteTable("shop_addresses",{account:text("account").primaryKey(),sealed:text("sealed").notNull()});

export const shopPasswordAccounts = sqliteTable("shop_password_accounts", {
  id: text("id").primaryKey(), emailKey: text("email_key").notNull().unique(),
  sealedEmail: text("sealed_email").notNull(), passwordHash: text("password_hash").notNull(),
  recoveryHash: text("recovery_hash"), generation: integer("generation").notNull().default(1)
});
export const shopPasswordSessions = sqliteTable("shop_password_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  account: text("account").notNull().references(() => shopPasswordAccounts.id, {onDelete:"cascade"}),
  generation: integer("generation").notNull(), expires: integer("expires").notNull()
}, t => [index("shop_password_sessions_account").on(t.account), index("shop_password_sessions_expiry").on(t.expires)]);
export const shopPasswordResets = sqliteTable("shop_password_resets", {
  tokenHash: text("token_hash").primaryKey(),
  account: text("account").notNull().references(() => shopPasswordAccounts.id, {onDelete:"cascade"}),
  generation: integer("generation").notNull(), expires: integer("expires").notNull()
}, t => [index("shop_password_resets_account").on(t.account), index("shop_password_resets_expiry").on(t.expires)]);
export const shopPasswordLimits = sqliteTable("shop_password_limits", {
  bucket: text("bucket").primaryKey(), attempts: integer("attempts").notNull(), expires: integer("expires").notNull()
}, t => [index("shop_password_limits_expiry").on(t.expires)]);
