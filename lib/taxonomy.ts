export const tagGroups = {
  "触发音": [
    "舔耳", "采耳", "口腔音", "手指采耳", "捂耳", "耳部按摩", "吹耳", "吸管音", "心跳声",
    "道具触发音", "高强度触发音", "键盘", "轻敲", "纸张", "雨声", "环境音", "头皮按摩",
  ],
  "演绎": ["Cosplay", "情景演绎"],
  "人声": ["轻语", "无人声"],
} as const;

export const tagNames: string[] = Object.values(tagGroups).flat();

export const earLickingTerms = String.raw`舔(?:一?舔)?耳(?:朵)?|(?:双耳|耳朵)(?:轻{1,2})?舔(?:舔)?|耳舐め?|耳なめ|耳ぺろ|귀\s*핥기|이어리킹|\bear[\s-]*(?:lick(?:ing|s)?|eating|noms?)\b|\blicks?\s+(?:your|both)\s+ears?\b`;
export const cosplayTerms = String.raw`\bcos(?:play)?\b|角色装扮|角色变装|扮装|コスプレ|코스프레`;

const patterns: Record<string, RegExp> = {
  "舔耳": new RegExp(earLickingTerms, "i"),
  "采耳": /采耳|掏耳|挖耳|ear[ -]?clean/i,
  "口腔音": /口[腔月]音|口腔|口月空|孔雀鱼|弹舌|mouth sounds?/i,
  "手指采耳": /(?:手指|指尖|指腹).{0,5}(?:掏耳|采耳|扣耳|抠耳|挖耳)|金手指/i,
  "捂耳": /捂耳|堵耳|ear[ -]?cupp/i,
  "耳部按摩": /揉耳|搓耳|耳(?:部|朵|廓)?按摩|ear[ -]?(?:rubb|massage)/i,
  "吹耳": /吹耳|吹气|耳边呼吸|ear[ -]?blow/i,
  "吸管音": /吸管|straw sounds?/i,
  "心跳声": /心跳|心音|heartbeat/i,
  "道具触发音": /道具触发|多(?:种|个)?道具|prop triggers?/i,
  "高强度触发音": /高强度触发|强刺激触发|破除免疫|击破免疫|免疫向/i,
  "键盘": /键盘|打字|keyboard|typing/i,
  "轻敲": /轻敲|敲击|tapp?ing/i,
  "纸张": /纸张|翻页|paper|page.turn/i,
  "雨声": /雨声|雨打|下雨|rain sounds?|raining/i,
  "环境音": /环境音|白噪声|白噪音|ambient|white noise/i,
  "头皮按摩": /头皮|拨弄发丝|scalp|hair play/i,
  "Cosplay": new RegExp(cosplayTerms, "i"),
  "情景演绎": /情景|角色扮演|role[ -]?play/i,
  "轻语": /轻语|轻声|耳语|whisper|soft[ -]?spoken/i,
  "无人声": /无人声|无人语|无说话|不说话|no (?:talking|speaking|voice)|nonverbal/i,
};

export function cleanTags(tags: unknown): string[] | null {
  if (!Array.isArray(tags) || tags.length > tagNames.length || tags.some(tag => typeof tag !== "string" || !tagNames.includes(tag))) return null;
  return tagNames.filter(tag => tags.includes(tag));
}

export function suggestTags(text: string) {
  const tags = tagNames.filter(tag => patterns[tag].test(text));
  return tags.includes("无人声") ? tags.filter(tag => tag !== "轻语") : tags;
}
