import { catalog } from "../../../lib/catalog";
import { libraryJson, parseSource, readLibraryInput, requireLibraryWrite } from "../../../lib/library";
import { suggestTags } from "../../../lib/taxonomy";

type BilibiliVideo = {
  title?: string;
  desc?: string;
  duration?: number;
  owner?: { name?: string };
  pages?: { page?: number; part?: string; duration?: number }[];
};

function durationText(seconds?: number) {
  if (typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds <= 0) return "";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export async function POST(request: Request) {
  const rejected = await requireLibraryWrite(request);
  if (rejected) return rejected;
  const input = await readLibraryInput(request);
  const source = input && parseSource(input);
  if (!source) return libraryJson({ error: "请检查视频链接。" }, 400);
  try {
    const options = { signal: AbortSignal.timeout(6500), redirect: "manual" as const, headers: { "Accept": "application/json" } };
    if (source.platform === "youtube") {
      const lookup = new URL("https://www.youtube.com/oembed");
      lookup.searchParams.set("url", "https://www.youtube.com/watch?v=" + source.videoId);
      lookup.searchParams.set("format", "json");
      const response = await fetch(lookup, options);
      if (!response.ok) throw new Error("YouTube metadata unavailable");
      const data = await response.json<{ title?: string; author_name?: string }>();
      if (typeof data.title !== "string" || !data.title.trim()) throw new Error("Unknown video");
      return libraryJson({ title: data.title.slice(0, 120), creator: data.author_name?.slice(0, 80) ?? "", duration: "", tags: suggestTags(data.title) });
    }
    const lookup = new URL("https://api.bilibili.com/x/web-interface/view");
    lookup.searchParams.set("bvid", source.videoId);
    const response = await fetch(lookup, options);
    if (!response.ok) throw new Error("Bilibili metadata unavailable");
    const payload = await response.json<{ code?: number; data?: BilibiliVideo }>();
    const data = payload.data;
    if (payload.code !== 0 || !data?.title) throw new Error("Unknown video");
    const page = data.pages?.find(page => page.page === source.part);
    if (!page && source.part > 1) return libraryJson({ error: "没有找到这个分集，请检查分集号。" }, 404);
    const title = [data.title, data.pages && data.pages.length > 1 ? page?.part : ""].filter(Boolean).join(" · ");
    return libraryJson({
      title: title.slice(0, 120), creator: data.owner?.name?.slice(0, 80) ?? "",
      duration: durationText(page?.duration ?? data.duration), tags: suggestTags(title + " " + (data.desc ?? "").slice(0, 300)),
    });
  } catch (error) {
    console.info("Public provider metadata unavailable", source.platform, error instanceof Error ? error.message : "Unknown error");
    const cached = catalog.find(item => source.platform === "youtube"
      ? item.youtubeId === source.videoId
      : source.part === 1 && item.bvid === source.videoId);
    if (cached) return libraryJson({
      title: cached.title, creator: cached.creator, duration: cached.duration ?? "", tags: cached.tags, source: "catalog",
    });
    return libraryJson({ error: "原平台暂未返回公开信息，可以手动补录标题与标签。" }, 502);
  }
}
