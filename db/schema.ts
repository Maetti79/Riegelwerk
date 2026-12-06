import { sqliteTable, text, integer, uniqueIndex, index } from "drizzle-orm/sqlite-core";
const records = (name: string) => sqliteTable(name, {id: text("id").primaryKey(), data: text("data").notNull()});
export const products=records("products");
export const settings=records("settings");
export const profiles=records("profiles");
export const carts=sqliteTable("carts", {id:text("id").primaryKey(),data:text("data").notNull().default("{}"),version:integer("version").notNull().default(0)});
export const orders=sqliteTable("orders",{id:text("id").primaryKey(),customer:text("customer").notNull(),request_key:text("request_key").notNull(),data:text("data").notNull(),status:text("status").notNull(),created:text("created").notNull()},t=>[uniqueIndex("orders_request").on(t.customer,t.request_key),index("orders_customer").on(t.customer,t.created)]);
