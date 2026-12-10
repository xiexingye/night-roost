import source from "./catalog.json";

type CuratedVideo = {
  slug: string; bvid?: string; youtubeId?: string; title: string; creator: string;
  category: string; tags: string[]; detail: string; duration?: string; views?: number; thumbnailStyle?: string;
  access?: string;
  thumbnail?: string;
  originalTitle?: string;
  collectionTag?: string;
};

export const catalog: CuratedVideo[] = source;

export function curatedKey(item: CuratedVideo) {
  return item.youtubeId ? `youtube:${item.youtubeId}` : `bilibili:${item.bvid}:1`;
}

export const curatedKeys = new Set(catalog.map(curatedKey));
