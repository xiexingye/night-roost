import { isAdmin, loginCookie, logoutCookie } from "./auth";

function page(message: string = "", status = 200) {
  const signedIn = isAdmin();
  return new Response(`<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>管理 · 夜栖</title><link rel="stylesheet" href="/style.css"></head>
<body><main class="wrap"><section class="browse">
<h1>${signedIn ? "夜栖管理" : "登录夜栖"}</h1>
${message ? `<p class="playback-note" role="alert">${message}</p>` : ""}
<form action="/admin" method="post" class="entry-form">
${signedIn ? '<input type="hidden" name="action" value="logout">' :
  '<label class="full-field">管理员密码<input name="password" type="password" autocomplete="current-password" required maxlength="128"></label>'}
<div class="full-field form-actions"><button type="submit" class="button owner-action">${signedIn ? "退出登录" : "登录"}</button>
${signedIn ? '<a href="/#browse">管理收录</a>' : '<a href="/">返回网站</a>'}</div>
</form></section></main></body></html>`, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}

export async function adminPage(request: Request) {
  if (request.method === "GET") return page();
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/x-www-form-urlencoded" || !request.body) {
    return page("请输入管理员密码。", 400);
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes += chunk.value.byteLength;
      if (bytes > 2048) {
        await reader.cancel();
        return page("请求过长。", 413);
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  const fields = new URLSearchParams(text);
  const logout = fields.get("action") === "logout";
  const password = fields.get("password");
  const cookie = logout ? logoutCookie() : password && password.length <= 128 && loginCookie(password);
  if (!cookie) return page("密码不正确。", 401);
  return new Response(null, { status: 303, headers: {
    Location: logout ? "/admin" : "/#browse", "Set-Cookie": cookie, "Cache-Control": "private, no-store",
  } });
}
