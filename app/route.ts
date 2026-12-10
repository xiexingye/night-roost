import directory from "./directory.html?raw";
import { renderLibraryPage } from "./library-page";

export function GET(request: Request) {
  const url = new URL(request.url);
  if (["sound", "entry", "bvid", "youtube"].some(param => url.searchParams.has(param))) {
    return new Response(null, { status: 308, headers: { Location: "/watch" + url.search } });
  }
  return renderLibraryPage("directory", directory);
}
