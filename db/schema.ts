import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, uniqueIndex, index } from "drizzle-orm/sqlite-core";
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
