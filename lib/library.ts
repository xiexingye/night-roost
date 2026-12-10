import { eq } from "drizzle-orm";
import { entries } from "../db/schema";
import { isAdmin } from "../vps/auth";
import { cleanTags, suggestTags } from "./taxonomy";

export const entryFields = {
  id: entries.id, platform: entries.platform, videoId: entries.videoId,
  part: entries.part, title: entries.title, creator: entries.creator,
  category: entries.category, tags: entries.tags, duration: entries.duration, access: entries.access,
  visibility: entries.visibility, createdAt: entries.createdAt, updatedAt: entries.updatedAt,
};

export function fieldsFor(admin: boolean) {
  return admin ? { ...entryFields, notes: entries.notes } : entryFields;
}

export function visibleTo(admin: boolean) {
  return admin ? undefined : eq(entries.visibility, "public");
}

export async function libraryViewer() {
  const admin = isAdmin();
  return { signedIn: admin, admin };
}

export function libraryJson(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export function fromSameSite(request: Request) {
  const origin = request.headers.get("Origin");
  return !(origin && origin !== new URL(request.url).origin) && request.headers.get("Sec-Fetch-Site") !== "cross-site";
}

export async function requireLibraryWrite(request: Request) {
  if (!fromSameSite(request)) {
    return libraryJson({ error: "请在本站管理收录。" }, 403);
  }
  const viewer = await libraryViewer();
  if (!viewer.admin) return libraryJson({ error: "需要管理员权限。" }, viewer.signedIn ? 403 : 401);
  return null;
}

export async function readLibraryInput(request: Request): Promise<Record<string, unknown> | null> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json" || !request.body) {
    return null;
  }
  const reader = request.body.getReader();
  try {
    const decoder = new TextDecoder();
    let length = 0;
    let text = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 16_384) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const value: unknown = JSON.parse(text + decoder.decode());
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export function parseMetadata(input: Record<string, unknown>) {
  const { title, creator = "", category = "", duration = "", notes = "", visibility = "private", access = "unknown" } = input;
  if (typeof title !== "string" || !title.trim() || title.length > 120 ||
      typeof creator !== "string" || creator.length > 80 ||
      typeof category !== "string" || category.length > 30 ||
      typeof notes !== "string" || notes.length > 1000 ||
      typeof duration !== "string" || (duration.trim() && !/^(?:\d{1,3}:)?\d{1,3}:[0-5]\d$/.test(duration.trim())) ||
      (visibility !== "private" && visibility !== "public") ||
      (access !== "unknown" && access !== "free" && access !== "preview" && access !== "paid")) return null;
  const tags = input.tags === undefined ? suggestTags(title + " " + category) : cleanTags(input.tags);
  if (!tags) return null;
  return {
    title: title.trim(), creator: creator.trim(), category: category.trim() || "未分类",
    duration: duration.trim(), notes: notes.trim(), visibility, access, tags,
  } as const;
}

export function parseSource(input: Record<string, unknown>) {
  const { platform, videoId, part = 1 } = input;
  if (typeof videoId !== "string" || typeof part !== "number" || !Number.isSafeInteger(part) || part < 1 || part > 100000) return null;
  if (platform === "bilibili" && videoId.length === 12 && /^BV[A-Za-z0-9]{10}$/.test(videoId)) return { platform, videoId, part } as const;
  if (platform === "youtube" && videoId.length === 11 && /^[A-Za-z0-9_-]{11}$/.test(videoId) && part === 1) return { platform, videoId, part } as const;
  return null;
}

export function libraryError(error: unknown) {
  console.error("Library request failed", error instanceof Error ? error.name : "Unknown error");
  return libraryJson({ error: "资源库暂时不可用，请稍后重试。" }, 503);
}
