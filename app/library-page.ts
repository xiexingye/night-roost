import shell from "./library.html?raw";

export function renderLibraryPage(page: "directory" | "watch", content: string) {
  const html = shell.replace('data-page="PAGE_MODE"', `data-page="${page}"`)
    .replace("<!-- PAGE_CONTENT -->", () => content);
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
