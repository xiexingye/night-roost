import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { adminPassword, secure } from "./config";

const context = new AsyncLocalStorage<boolean>();
const cookieName = secure ? "__Host-yq_admin" : "yq_admin_local";
const cookieAttributes = `Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
const sessionSeconds = 8 * 60 * 60;
const passwordHash = hash(adminPassword);

function hash(value: string) {
  return createHash("sha256").update(value).digest();
}

function signature(expiry: string) {
  return createHmac("sha256", adminPassword).update("night-roost-admin:" + expiry).digest("hex");
}

export function isAdmin() {
  return context.getStore() === true;
}

export function runWithSession<T>(request: Request, handle: () => T) {
  const cookie = request.headers.get("cookie")?.split(";").map(part => part.trim())
    .find(part => part.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  const match = cookie?.match(/^(\d{1,12})\.([a-f0-9]{64})$/);
  const valid = Boolean(match && Number(match[1]) > Math.floor(Date.now() / 1000) &&
    timingSafeEqual(Buffer.from(match[2], "hex"), Buffer.from(signature(match[1]), "hex")));
  return context.run(valid, handle);
}

export function loginCookie(password: string) {
  if (!timingSafeEqual(hash(password), passwordHash)) return null;
  const expiry = String(Math.floor(Date.now() / 1000) + sessionSeconds);
  return `${cookieName}=${expiry}.${signature(expiry)}; ${cookieAttributes}; Max-Age=${sessionSeconds}`;
}

export function logoutCookie() {
  return `${cookieName}=; ${cookieAttributes}; Max-Age=0`;
}
