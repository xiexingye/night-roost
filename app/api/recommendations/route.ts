import { matchingVideos, tagIntent } from "../../../lib/discovery";
import { fromSameSite, libraryError, libraryJson, readLibraryInput } from "../../../lib/library";
import { readModelIntent } from "../../../lib/listening-intent";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    if (!fromSameSite(request)) return libraryJson({ error: "请在本站操作。" }, 403);
    const input = await readLibraryInput(request);
    const query = typeof input?.query === "string" ? input.query.trim() : "";
    if (!query || query.length > 180) return libraryJson({ error: "请输入 1–180 字的声音偏好。" }, 400);
    const intent = await readModelIntent(query, {
      apiKey: process.env.DASHSCOPE_API_KEY,
      baseUrl: process.env.DASHSCOPE_BASE_URL,
      model: process.env.DASHSCOPE_MODEL,
    });
    const candidates = await matchingVideos(intent ?? tagIntent(query));
    return libraryJson({ mode: intent ? "model" : "tags", picks: candidates.slice(0, 5) });
  } catch (error) {
    return libraryError(error);
  }
}
