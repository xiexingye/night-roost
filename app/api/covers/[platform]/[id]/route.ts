const bilibiliImageHosts = new Set(["i0.hdslb.com", "i1.hdslb.com", "i2.hdslb.com"]);
const cacheControl = "public, max-age=86400, s-maxage=86400";

function bilibiliImage(value: string) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || !bilibiliImageHosts.has(url.hostname)
      || !url.pathname.startsWith("/bfs/") || url.username || url.password || url.port) return null;
  url.protocol = "https:";
  return url.href;
}

export async function GET(_request: Request, { params }: { params: Promise<{ platform: string; id: string }> }) {
  const { platform, id } = await params;
  const youtube = platform === "youtube" && id.length === 11 && /^[A-Za-z0-9_-]{11}$/.test(id);
  const bilibili = platform === "bilibili" && id.length === 12 && /^BV[A-Za-z0-9]{10}$/.test(id);
  if (!youtube && !bilibili) return new Response(null, { status: 404 });

  try {
    const upstream = new URL(youtube
      ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
      : `https://api.bilibili.com/x/web-interface/view?bvid=${id}`);
    const response = await fetch(upstream, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    if (response.ok && youtube && response.body && response.headers.get("Content-Type")?.startsWith("image/jpeg")) {
      return new Response(response.body, {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": cacheControl, "X-Content-Type-Options": "nosniff" },
      });
    }
    if (response.ok && bilibili) {
      const payload = await response.json<{ code?: number; data?: { pic?: string } }>();
      const location = payload.code === 0 && payload.data?.pic ? bilibiliImage(payload.data.pic) : null;
      if (location) return new Response(null, { status: 302, headers: { "Location": location, "Cache-Control": cacheControl } });
    }
  } catch {
    // The catalog retains its visual fallback when a provider is unavailable.
  }
  return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
}
