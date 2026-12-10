const originUrl = new URL(process.env.PUBLIC_ORIGIN || "http://127.0.0.1:3000");
export const secure = originUrl.protocol === "https:";
const local = ["localhost", "127.0.0.1"].includes(originUrl.hostname);
if ((!secure && !(local && originUrl.protocol === "http:")) ||
    originUrl.pathname !== "/" || originUrl.search || originUrl.hash ||
    originUrl.username || originUrl.password) {
  throw new Error("PUBLIC_ORIGIN must be an HTTPS origin or a loopback HTTP origin.");
}

export const origin = originUrl.origin;
export const adminPassword = process.env.ADMIN_PASSWORD || "";
if (adminPassword.length < 32 || adminPassword.length > 128) {
  throw new Error("Set ADMIN_PASSWORD to a random 32–128 character password.");
}
