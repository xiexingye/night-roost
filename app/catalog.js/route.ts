import { catalog } from "../../lib/catalog";
import { cosplayTerms, earLickingTerms, tagGroups } from "../../lib/taxonomy";

export function GET() {
  return new Response(`"use strict";\nconst episodes = ${JSON.stringify(catalog)};\nconst tagGroups = ${JSON.stringify(tagGroups)};\nconst earLickingTerms = ${JSON.stringify(earLickingTerms)};\nconst cosplayTerms = ${JSON.stringify(cosplayTerms)};\n`, {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" },
  });
}
