import { eq } from "drizzle-orm";
import { getDb } from "../db";
import { entries } from "../db/schema";
import { catalog, curatedKey } from "./catalog";
import type { ListeningIntent } from "./listening-intent";
import { suggestTags } from "./taxonomy";

export function localDay() {
  return Math.floor((Date.now() + 8 * 60 * 60 * 1000) / 86_400_000);
}

export async function publicEntries() {
  return getDb().select({
    id: entries.id, platform: entries.platform, title: entries.title, creator: entries.creator,
    tags: entries.tags, category: entries.category, access: entries.access, duration: entries.duration,
  }).from(entries).where(eq(entries.visibility, "public")).all();
}

function durationMinutes(raw = "") {
  return raw ? raw.split(":").reduce((total, part) => total * 60 + Number(part), 0) / 60 : null;
}

export function tagIntent(query: string): ListeningIntent {
  const quiet = /无人声|不想听人声|不要人声|不要说话|没有人声|无说话|不说话|no talking/i.test(query);
  const onlyFree = /免费|free only/i.test(query);
  const platform = /youtube|油管/i.test(query) ? "youtube" : /b\s*站|哔哩哔哩/i.test(query) ? "bilibili" : null;
  const maxMatch = /(?:不超过|少于|短于)\s*(\d{1,3})\s*分钟|(\d{1,3})\s*分钟\s*(?:内|以内|以下|之内)/.exec(query);
  const around = /(?:大约|大概)?\s*(\d{1,3})\s*分钟/.exec(query);
  const excludedTags = [...query.matchAll(/(?:不要|不喜欢|不想听|排除|别来)([^，。；,]{1,8})/g)].flatMap(match => suggestTags(match[1]));
  return {
    requiredTags: quiet ? ["无人声"] : [],
    anyOfTags: suggestTags(query).filter(tag => tag !== "无人声" && !excludedTags.includes(tag)),
    preferredTags: [],
    excludedTags, platform, freeOnly: onlyFree,
    maxMinutes: maxMatch ? Number(maxMatch[1] || maxMatch[2]) : null,
    targetMinutes: around ? Number(around[1]) : null,
    minMinutes: null,
    creator: null,
  };
}

export async function matchingVideos(intent: ListeningIntent) {
  const { requiredTags, anyOfTags, preferredTags, excludedTags, platform: desiredPlatform,
    freeOnly, minMinutes, maxMinutes, targetMinutes, creator: desiredCreator } = intent;
  const curated = catalog.map(item => ({
    key: curatedKey(item), title: item.title, creator: item.creator, tags: item.tags,
    platform: item.youtubeId ? "youtube" : "bilibili", duration: item.duration, access: item.access,
  }));
  const saved = (await publicEntries()).map(item => ({
    ...item, key: "entry:" + item.id, tags: item.tags.length ? item.tags : suggestTags(item.title + " " + item.category),
  }));
  return [...saved, ...curated].flatMap(item => {
    const minutes = durationMinutes(item.duration);
    const common = anyOfTags.filter(tag => item.tags.includes(tag));
    if (requiredTags.some(tag => !item.tags.includes(tag)) ||
        (freeOnly && item.access !== "free") ||
        (desiredPlatform && item.platform !== desiredPlatform) ||
        (desiredCreator && !item.creator.toLowerCase().includes(desiredCreator.toLowerCase())) ||
        (minMinutes !== null && (minutes === null || minutes < minMinutes)) ||
        (maxMinutes !== null && (minutes === null || minutes > maxMinutes)) ||
        excludedTags.some(tag => item.tags.includes(tag)) ||
        (anyOfTags.length && !common.length)) return [];
    const preferred = preferredTags.filter(tag => item.tags.includes(tag));
    const reason = [...common, ...requiredTags, ...preferred, ...(freeOnly ? ["免费"] : []),
      ...((minMinutes !== null || maxMinutes !== null) && item.duration ? [item.duration] : [])];
    const timeScore = targetMinutes !== null && minutes !== null ? 1 / (1 + Math.abs(minutes - targetMinutes)) : 0;
    const { key, title, creator, tags, platform, duration } = item;
    return [{ key, title, creator, tags, platform, duration: duration ?? "", score: common.length * 2 + preferred.length + timeScore,
      reason: reason.length ? [...new Set(reason)].join(" · ") : tags.join(" · ") || "站内已收录" }];
  }).sort((a, b) => b.score - a.score).slice(0, 24);
}
