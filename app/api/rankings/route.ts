import { count, eq, gte, sql } from "drizzle-orm";
import { getDb } from "../../../db";
import { entries, playOpens } from "../../../db/schema";
import { isAdmin } from "../../../vps/auth";
import { curatedKeys } from "../../../lib/catalog";
import { localDay, publicEntries } from "../../../lib/discovery";
import { fromSameSite, libraryError, libraryJson, readLibraryInput } from "../../../lib/library";

export const dynamic = "force-dynamic";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const cookieName = "yq_viewer";

export async function GET() {
  try {
    const day = localDay();
    const [rows, items] = await Promise.all([
      getDb().select({
        key: playOpens.sourceKey,
        month: count(),
        week: sql<number>`sum(case when ${playOpens.day} >= ${day - 6} then 1 else 0 end)`,
      }).from(playOpens).where(gte(playOpens.day, day - 29)).groupBy(playOpens.sourceKey).all(),
      publicEntries(),
    ]);
    const visible = new Set([...curatedKeys, ...items.map(item => "entry:" + item.id)]);
    const format = (window: "week" | "month") => rows
      .filter(row => visible.has(row.key) && row[window] > 0)
      .sort((a, b) => b[window] - a[window] || a.key.localeCompare(b.key))
      .slice(0, 10).map(row => ({ key: row.key, opens: row[window] }));
    return libraryJson({ week: format("week"), month: format("month") });
  } catch (error) {
    return libraryError(error);
  }
}

export async function POST(request: Request) {
  try {
    if (!fromSameSite(request)) return libraryJson({ error: "请在本站操作。" }, 403);
    const input = await readLibraryInput(request);
    const key = input?.key;
    if (typeof key !== "string" || key.length > 50) return libraryJson({ error: "无效作品。" }, 400);
    if (!curatedKeys.has(key)) {
      const id = key.startsWith("entry:") && key.slice(6);
      if (!id || !uuid.test(id)) return libraryJson({ error: "找不到这条作品。" }, 404);
      const item = await getDb().select({ visibility: entries.visibility }).from(entries).where(eq(entries.id, id)).get();
      if (item?.visibility !== "public") return libraryJson({ error: "找不到这条作品。" }, 404);
    }
    const admin = isAdmin();
    const value = request.headers.get("Cookie")?.split(";").map(cookie => cookie.trim()).find(cookie => cookie.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
    const newCookie = !admin && (!value || !uuid.test(value)) ? crypto.randomUUID() : null;
    const identity = admin ? "admin" : "guest:" + (newCookie ?? value);
    const day = localDay();
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity + ":" + day));
    const viewerKey = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    await getDb().insert(playOpens).values({ day, sourceKey: key, viewerKey }).onConflictDoNothing().run();
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    if (newCookie) headers.set("Set-Cookie", `${cookieName}=${newCookie}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`);
    return new Response(null, { status: 204, headers });
  } catch (error) {
    return libraryError(error);
  }
}
