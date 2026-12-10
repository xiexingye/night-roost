const minute = 60_000;
const buckets = new Map<string, { count: number; expires: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [key, window] of buckets) {
    if (window.expires <= now) buckets.delete(key);
  }
}, minute).unref();

export function clientAllowed(address: string, group: string, perMinute: number) {
  const key = group + ":" + address;
  const now = Date.now();
  const window = buckets.get(key);
  if (window && window.expires > now) return ++window.count <= perMinute;
  if (!window && buckets.size >= 100_000) return false;
  buckets.set(key, { count: 1, expires: now + minute });
  return true;
}
