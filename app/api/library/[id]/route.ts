import { and, eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { entries } from "../../../../db/schema";
import {
  fieldsFor, libraryError, libraryJson, libraryViewer, parseMetadata,
  readLibraryInput, requireLibraryWrite, visibleTo,
} from "../../../../lib/library";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

function notFound() {
  return libraryJson({ error: "找不到这条作品。" }, 404);
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const { admin } = await libraryViewer();
    const item = await getDb().select(fieldsFor(admin)).from(entries)
      .where(and(eq(entries.id, id), visibleTo(admin))).get();
    return item ? libraryJson({ item }) : notFound();
  } catch (error) {
    return libraryError(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const rejected = await requireLibraryWrite(request);
    if (rejected) return rejected;
    const { id } = await params;
    const input = await readLibraryInput(request);
    const metadata = input && parseMetadata(input);
    if (!metadata) return libraryJson({ error: "请检查标题、分类和时长。" }, 400);
    const [item] = await getDb().update(entries)
      .set({ ...metadata, tags: input?.tags === undefined ? undefined : metadata.tags, updatedAt: Date.now() })
      .where(eq(entries.id, id)).returning();
    return item ? libraryJson({ item }) : notFound();
  } catch (error) {
    return libraryError(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const rejected = await requireLibraryWrite(request);
    if (rejected) return rejected;
    const { id } = await params;
    const [existing] = await getDb().delete(entries).where(eq(entries.id, id)).returning({ id: entries.id });
    return existing ? libraryJson({ removed: true }) : notFound();
  } catch (error) {
    return libraryError(error);
  }
}
