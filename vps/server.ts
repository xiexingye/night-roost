import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { isIP } from "node:net";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import * as directory from "../app/route";
import * as watch from "../app/watch/route";
import * as catalog from "../app/catalog.js/route";
import * as library from "../app/api/library/route";
import * as entry from "../app/api/library/[id]/route";
import * as rankings from "../app/api/rankings/route";
import * as recommendations from "../app/api/recommendations/route";
import * as covers from "../app/api/covers/[platform]/[id]/route";
import * as preview from "../app/api/import-preview/route";
import { adminPage } from "./admin";
import { isAdmin, runWithSession } from "./auth";
import { origin, secure } from "./config";
import { clientAllowed } from "./limits";

type Params = { params: Promise<Record<string, string>> };
type Handler = (request: Request, context: Params) => Response | Promise<Response>;

const siteAccess = process.env.SITE_ACCESS || "private";
if (siteAccess !== "private" && siteAccess !== "public") throw new Error("SITE_ACCESS must be private or public.");
const root = resolve(import.meta.dirname, "..");
const staticFiles = new Map([
  ["/style.css", "text/css; charset=utf-8"],
  ["/app.js", "text/javascript; charset=utf-8"],
  ["/discovery.js", "text/javascript; charset=utf-8"],
]);
const routes = [
  { pattern: /^\/$/, methods: { GET: directory.GET } },
  { pattern: /^\/watch$/, methods: { GET: watch.GET } },
  { pattern: /^\/catalog\.js$/, methods: { GET: catalog.GET } },
  { pattern: /^\/api\/library$/, methods: { GET: library.GET, POST: library.POST } },
  { pattern: /^\/api\/library\/(?<id>[a-f0-9-]{36})$/, methods: { GET: entry.GET, PATCH: entry.PATCH, DELETE: entry.DELETE } },
  { pattern: /^\/api\/rankings$/, methods: { GET: rankings.GET, POST: rankings.POST }, limit: ["rankings", 60] as const },
  { pattern: /^\/api\/recommendations$/, methods: { POST: recommendations.POST }, limit: ["recommendations", 30] as const },
  { pattern: /^\/api\/covers\/(?<platform>bilibili|youtube)\/(?<id>[A-Za-z0-9_-]{11,12})$/, methods: { GET: covers.GET }, limit: ["covers", 120] as const },
  { pattern: /^\/api\/import-preview$/, methods: { POST: preview.POST }, limit: ["import", 30] as const },
];

function rejected(status: number, error: string) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });
}

function tooManyRequests() {
  return new Response("请求过于频繁，请稍后再试。", { status: 429, headers: {
    "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "60",
  } });
}

async function asset(path: string, type: string, head: boolean) {
  const filename = resolve(root, "public", path.slice(1));
  const info = await stat(filename);
  const body = head ? null : Readable.toWeb(createReadStream(filename));
  return new Response(body as BodyInit | null, { headers: {
    "Content-Type": type, "Content-Length": String(info.size), "Cache-Control": "public, max-age=3600",
  } });
}

async function handle(request: Request, address: string, head: boolean) {
  const { pathname } = new URL(request.url);
  if (pathname === "/healthz" && request.method === "GET") return new Response("ok", { headers: { "Cache-Control": "no-store" } });
  if (!["GET", "HEAD"].includes(request.method) && request.headers.get("origin") !== origin) {
    return rejected(403, "请在本站操作。");
  }
  if (pathname === "/admin") {
    if (request.method === "POST" && !isAdmin() &&
        (!clientAllowed(address, "admin", 8) || !clientAllowed("all", "admin", 80))) {
      return tooManyRequests();
    }
    return adminPage(request);
  }
  const type = staticFiles.get(pathname);
  if (type && request.method === "GET") return asset(pathname, type, head);
  if (siteAccess === "private" && !isAdmin()) {
    if (request.method === "GET" && ["/", "/watch"].includes(pathname)) {
      return new Response(null, { status: 303, headers: { Location: "/admin", "Cache-Control": "private, no-store" } });
    }
    return rejected(401, "请先登录夜栖。");
  }
  for (const { pattern, methods, limit } of routes) {
    const match = pattern.exec(pathname);
    if (!match) continue;
    const handler = (methods as Record<string, Handler>)[request.method];
    if (!Object.hasOwn(methods, request.method)) {
      return new Response(null, { status: 405, headers: { Allow: Object.keys(methods).join(", ") } });
    }
    if (limit && !clientAllowed(address, ...limit)) return tooManyRequests();
    return handler(request, { params: Promise.resolve(match.groups ?? {}) });
  }
  return rejected(404, "找不到这个页面。");
}

const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (incoming, outgoing) => {
  try {
    const path = incoming.url || "/";
    const url = new URL(path, origin);
    if (!path.startsWith("/") || url.origin !== origin) {
      outgoing.writeHead(400).end();
      return;
    }

    const method = incoming.method || "GET";
    const head = method === "HEAD";
    const options: RequestInit & { duplex?: "half" } = { method: head ? "GET" : method, headers: {} };
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (typeof value === "string") headers.set(name, value);
    }
    options.headers = headers;
    if (method !== "GET" && !head) {
      options.body = Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
      options.duplex = "half";
    }
    const request = new Request(url, options);
    const forwarded = process.env.TRUST_PROXY === "1" && headers.get("x-forwarded-for");
    const address = forwarded && isIP(forwarded) ? forwarded : incoming.socket.remoteAddress || "unknown";
    const response = await runWithSession(request, () => handle(request, address, head));
    const responseHeaders = new Headers(response.headers);
    responseHeaders.set("X-Content-Type-Options", "nosniff");
    responseHeaders.set("X-Frame-Options", "DENY");
    responseHeaders.set("Referrer-Policy", "strict-origin-when-cross-origin");
    if (secure) responseHeaders.set("Strict-Transport-Security", "max-age=31536000");
    if (siteAccess === "private") responseHeaders.set("Cache-Control", "private, no-store");
    outgoing.writeHead(response.status, Object.fromEntries(responseHeaders));
    if (head || !response.body) {
      await response.body?.cancel();
      outgoing.end();
    } else {
      await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), outgoing);
    }
  } catch (error) {
    if (!outgoing.headersSent) {
      console.error("Request failed", error instanceof Error ? error.name : "Unknown error");
      outgoing.writeHead(500, { "Cache-Control": "private, no-store" }).end("服务器暂时无法处理请求。");
    } else outgoing.destroy();
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, process.env.HOST || "127.0.0.1", () => console.log("夜栖已启动，端口 " + port));
