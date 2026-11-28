import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Documentos JSON normalizados por src/lib/normalize.ts. El id también es columna para upserts y borrados precisos. */
export const clubs = pgTable("clubs", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const competitions = pgTable("competitions", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sponsors = pgTable("sponsors", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  data: text("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const leads = pgTable("leads", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const auditLog = pgTable("audit_log", {
  id: text("id").primaryKey(),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull(),
});

export const cloudSnapshots = pgTable("cloud_snapshots", {
  id: text("id").primaryKey(),
  revision: text("revision").notNull(),
  label: text("label").notNull(),
  summary: text("summary").notNull(),
  data: text("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
