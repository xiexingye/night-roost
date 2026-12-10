import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const entries = sqliteTable("library_entries", {
  id: text("id").primaryKey(),
  platform: text("platform", { enum: ["bilibili", "youtube"] }).notNull(),
  videoId: text("video_id").notNull(),
  part: integer("part").notNull().default(1),
  title: text("title").notNull(),
  creator: text("creator").notNull().default(""),
  category: text("category").notNull().default("未分类"),
  tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default([]),
  duration: text("duration").notNull().default(""),
  access: text("access", { enum: ["unknown", "free", "preview", "paid"] }).notNull().default("unknown"),
  visibility: text("visibility", { enum: ["private", "public"] }).notNull().default("private"),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, table => [
  uniqueIndex("library_entries_source").on(table.platform, table.videoId, table.part),
  index("library_entries_visibility_created").on(table.visibility, table.createdAt),
  check("library_entries_platform", sql`${table.platform} in ('bilibili', 'youtube')`),
  check("library_entries_part", sql`${table.part} >= 1 and (${table.platform} = 'bilibili' or ${table.part} = 1)`),
  check("library_entries_access", sql`${table.access} in ('unknown', 'free', 'preview', 'paid')`),
  check("library_entries_visibility", sql`${table.visibility} in ('private', 'public')`),
]);

export const playOpens = sqliteTable("play_opens", {
  day: integer("day").notNull(),
  sourceKey: text("source_key").notNull(),
  viewerKey: text("viewer_key").notNull(),
}, table => [primaryKey({ columns: [table.day, table.sourceKey, table.viewerKey] })]);
