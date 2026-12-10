import { desc } from "drizzle-orm";
import { getDb } from "../../../db";
import { entries } from "../../../db/schema";
import {
  fieldsFor, libraryError, libraryJson, libraryViewer, parseMetadata,
  parseSource, readLibraryInput, requireLibraryWrite, visibleTo,
} from "../../../lib/library";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const viewer = await libraryViewer();
    const items = await getDb().select(fieldsFor(viewer.admin)).from(entries)
      .where(visibleTo(viewer.admin)).orderBy(desc(entries.createdAt), desc(entries.id)).all();
    return libraryJson({ viewer, items });
  } catch (error) {
    return libraryError(error);
  }
}

export async function POST(request: Request) {
  try {
    const rejected = await requireLibraryWrite(request);
    if (rejected) return rejected;
    const input = await readLibraryInput(request);
    const source = input && parseSource(input);
    const metadata = input && parseMetadata(input);
    if (!source || !metadata) return libraryJson({ error: "请检查视频地址、标题和时长。" }, 400);
    const now = Date.now();
    const [item] = await getDb().insert(entries)
      .values({ ...source, ...metadata, id: crypto.randomUUID(), createdAt: now, updatedAt: now })
      .onConflictDoNothing({ target: [entries.platform, entries.videoId, entries.part] }).returning();
    return item ? libraryJson({ item }, 201) : libraryJson({ error: "这条视频分集已经收录。" }, 409);
  } catch (error) {
    return libraryError(error);
  }
}
