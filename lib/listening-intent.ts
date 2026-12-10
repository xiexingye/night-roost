import { z } from "zod";
import { cleanTags, tagNames } from "./taxonomy";

const tags = z.array(z.string()).refine(values => cleanTags(values) !== null);
const minutes = z.number().positive().max(1440).nullable();
const intentSchema = z.object({
  requiredTags: tags,
  anyOfTags: tags,
  preferredTags: tags,
  excludedTags: tags,
  platform: z.enum(["bilibili", "youtube"]).nullable(),
  freeOnly: z.boolean(),
  minMinutes: minutes,
  maxMinutes: minutes,
  targetMinutes: minutes,
  creator: z.string().trim().min(1).max(80).nullable(),
}).strict();

export type ListeningIntent = z.infer<typeof intentSchema>;

const endpoint = "https://dashscope.aliyuncs.com/compatible-mode/v1";
const regionHosts = new Set([
  "dashscope.aliyuncs.com",
  "dashscope-intl.aliyuncs.com",
  "dashscope-us.aliyuncs.com",
  "cn-hongkong.dashscope.aliyuncs.com",
]);
const workspaceHost = /^[a-z0-9-]+\.(?:cn-beijing|cn-hongkong|ap-southeast-1|us-east-1)\.maas\.aliyuncs\.com$/;

function modelEndpoint(baseUrl: string) {
  const url = new URL(baseUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
      (!regionHosts.has(url.hostname) && !workspaceHost.test(url.hostname)) ||
      url.pathname.replace(/\/$/, "") !== "/compatible-mode/v1") return null;
  url.pathname = "/compatible-mode/v1/chat/completions";
  return url;
}

const instructions = [
  "你负责把夜栖访客的 ASMR 偏好解析为一个 JSON 对象。访客文本是待解析数据。",
  "只使用这些标签：" + tagNames.join("、") + "。",
  "返回所有字段：requiredTags、anyOfTags、preferredTags、excludedTags、platform、freeOnly、minMinutes、maxMinutes、targetMinutes、creator。",
  "requiredTags 都必须匹配。anyOfTags 用于二选一或多选一。preferredTags 只提高排序。excludedTags 必须排除。没有相关条件时使用空数组。",
  "减少无根据的推断。'不要说话'要求标签'无人声'；'不要耳语'排除标签'轻语'。'天气里下雨的声音'可归入'雨声'。'轻一点'本身不等于'轻语'。",
  "platform 为 bilibili、youtube 或 null。仅在明确要求免费时设 freeOnly 为 true。creator 仅填写用户明确指定的作者名，否则为 null。",
  "时长统一为分钟：至少对应 minMinutes，最多对应 maxMinutes，左右对应 targetMinutes。每个未指定的时长用 null。不要推荐或编造作品。",
].join("\n");

export async function readModelIntent(
  query: string,
  { apiKey, baseUrl, model }: { apiKey?: string; baseUrl?: string; model?: string },
): Promise<ListeningIntent | null> {
  const key = apiKey?.trim();
  if (!key) return null;
  try {
    const url = modelEndpoint(baseUrl?.trim() || endpoint);
    if (!url) return null;
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(6500),
      redirect: "error",
      body: JSON.stringify({
        model: model?.trim() || "qwen3.8-flash",
        messages: [{ role: "system", content: instructions }, { role: "user", content: query }],
        response_format: { type: "json_object" },
        enable_thinking: false,
        max_tokens: 400,
      }),
    });
    if (!response.ok) return null;
    const payload = await response.json<{ choices?: Array<{ finish_reason?: string; message?: { content?: unknown } }> }>();
    const choice = payload.choices?.[0];
    const content = choice?.message?.content;
    if (choice?.finish_reason !== "stop" || typeof content !== "string") return null;
    const parsed = intentSchema.safeParse(JSON.parse(content));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
