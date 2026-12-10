"use strict";

const el = id => document.getElementById(id);
const watchPage = document.body.dataset.page === "watch";
const locationParams = new URLSearchParams(location.search);
const search = el("search");
const filters = el("filters");
const results = el("catalog");
const player = el("player");
const share = el("share");
const favorite = el("favorite");
const favoritesOnly = el("favorites-only");
const sort = el("sort");
const importDialog = el("import-dialog");
const importInput = el("import-input");
const importError = el("import-error");
const entryDialog = el("entry-dialog");
const entryForm = el("entry-form");
const entryError = el("entry-error");
const accessNames = { free: "免费", preview: "可试看", paid: "付费", unknown: "访问待确认" };
const tagNames = Object.values(tagGroups).flat();
const collectionTags = new Set(episodes.map(item => item.collectionTag).filter(Boolean));
let storedEntries = [];
let admin = false;
let editingEntry = null;
const requestedTag = locationParams.get("tag")?.toLowerCase();
let category = tagNames.find(tag => tag.toLowerCase() === requestedTag) || "全部";
const requestedView = locationParams.get("view");
const availableViews = collectionTags.size ? ["collection", "week", "month"] : ["week", "month"];
let catalogView = availableViews.includes(requestedView) ? requestedView : "all";
const catalogBatchSize = 5;
const requestedOffset = Number(locationParams.get("offset"));
let catalogOffset = Number.isSafeInteger(requestedOffset) && requestedOffset > 0 ? requestedOffset : 0;
let nextCatalogOffset = null;
let catalogReady = false;
let rankings = null;
let rankingFailed = false;
let current;
let shareTimer;
const favoritesKey = "asmr-library.favorites.v1";
const importTitlePrefix = "asmr-library.import-title:";
const noticeKey = "asmr-library.navigation-notice";

function isRankingView() {
  return catalogView === "week" || catalogView === "month";
}

function directoryUrl() {
  const url = new URL("/#browse", location.origin);
  if (category !== "全部") url.searchParams.set("tag", category);
  const source = watchPage ? locationParams.get("platform") : el("platform-filter").value;
  if (["bilibili", "youtube"].includes(source)) url.searchParams.set("platform", source);
  const savedOnly = watchPage ? locationParams.get("favorites") === "1" : favoritesOnly.checked;
  if (savedOnly) url.searchParams.set("favorites", "1");
  if (catalogView !== "all") url.searchParams.set("view", catalogView);
  const order = watchPage ? locationParams.get("sort") : sort.value;
  if (["popular", "original"].includes(order)) url.searchParams.set("sort", order);
  const phrase = watchPage ? locationParams.get("q") : search.value.trim();
  if (phrase) url.searchParams.set("q", phrase);
  if (!isRankingView() && !savedOnly && catalogOffset > 0) url.searchParams.set("offset", String(catalogOffset));
  return url;
}

function pageFor(item, keepDirectory = false) {
  const url = new URL("/watch", location.origin);
  if (keepDirectory) url.search = directoryUrl().search;
  if (item.entryId) {
    url.searchParams.set("entry", item.entryId);
  } else if (item.imported && item.youtubeId) {
    url.searchParams.set("youtube", item.youtubeId);
  } else if (item.imported) {
    url.searchParams.set("bvid", item.bvid);
    if (item.part > 1) url.searchParams.set("p", String(item.part));
  } else {
    url.searchParams.set("sound", item.slug);
  }
  return url;
}

function readNavigationState(key) {
  try { return JSON.parse(sessionStorage.getItem(key) || "null"); }
  catch { return null; }
}

function saveNavigationState(key, data) {
  try { sessionStorage.setItem(key, JSON.stringify(data)); }
  catch { /* Navigation remains available without session storage. */ }
}

function showNavigationNotice(key) {
  const notice = readNavigationState(noticeKey);
  if (notice?.key !== key) return;
  try { sessionStorage.removeItem(noticeKey); }
  catch { /* The message can still be displayed. */ }
  setCollectionStatus(notice.message);
}

function videoPart(value) {
  const part = Number(value);
  return Number.isSafeInteger(part) && part > 0 ? part : 1;
}

function parseBilibili(input) {
  const text = input.trim();
  const short = /^BV[A-Za-z0-9]{10}$/.exec(text);
  if (short) return { bvid: short[0], part: 1 };
  try {
    const url = new URL(/^(?:www\.|m\.)?bilibili\.com\//i.test(text) ? "https://" + text : text);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!["bilibili.com", "www.bilibili.com", "m.bilibili.com"].includes(url.hostname)
      || url.username || url.password || url.port) return null;
    const match = /^\/(?:zh-Hans\/)?video\/(BV[A-Za-z0-9]{10})\/?$/.exec(url.pathname);
    return match ? { bvid: match[1], part: videoPart(url.searchParams.get("p")) } : null;
  } catch {
    return null;
  }
}

function isYouTubeId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{11}$/.test(id);
}

function parseVideo(input) {
  const bilibili = parseBilibili(input);
  if (bilibili) return bilibili;
  try {
    const text = input.trim();
    const url = new URL(/^(?:(?:www\.|m\.)?youtube\.com|youtu\.be)\//i.test(text) ? "https://" + text : text);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    let id;
    if (url.hostname === "youtu.be") {
      id = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    } else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
      id = url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    }
    return isYouTubeId(id) ? { youtubeId: id } : null;
  } catch {
    return null;
  }
}

function videoKey(item) {
  return item.youtubeId ? "youtube:" + item.youtubeId : "bilibili:" + item.bvid + ":" + (item.part ?? 1);
}

function episodeKey(item) {
  return item.entryId ? "entry:" + item.entryId : videoKey(item);
}

function isEntryId(id) {
  return typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
}

function platform(item) {
  return item.youtubeId ? "YouTube" : "哔哩哔哩";
}

function readFavorites() {
  try {
    const list = JSON.parse(localStorage.getItem(favoritesKey) || "[]");
    return new Map(list.filter(item => item && (isEntryId(item.entryId) || isYouTubeId(item.youtubeId) || /^BV[A-Za-z0-9]{10}$/.test(item.bvid ?? "")))
      .map(item => [episodeKey(item), item]));
  } catch {
    return new Map();
  }
}

let favorites = readFavorites();

function entryToEpisode(item) {
  const source = item.platform === "youtube" ? { youtubeId: item.videoId } : { bvid: item.videoId, part: item.part };
  const legacyTag = item.category === "情景" ? "情景演绎" : item.category;
  const tags = item.tags?.length ? item.tags : tagNames.filter(tag => tag === legacyTag);
  return { ...item, ...source, tags, entryId: item.id, slug: "import" };
}

function resolveEpisode(ref, title = "") {
  const { bvid, part, youtubeId } = ref;
  const catalogued = youtubeId ? episodes.find(item => item.youtubeId === youtubeId) : part === 1 && episodes.find(item => item.bvid === bvid);
  const saved = favorites.get(episodeKey(ref));
  if (catalogued) return catalogued;
  if (saved) return saved;
  return {
    ...ref, imported: true, slug: "import", title: title || (youtubeId ? "YouTube 视频" : "B 站视频"),
    detail: youtubeId || bvid, category: part > 1 ? "第 " + part + " 集" : "未分类"
  };
}

function episodeSource(item) {
  if (item.youtubeId) return "https://www.youtube.com/watch?v=" + item.youtubeId;
  const url = new URL("https://www.bilibili.com/video/" + item.bvid + "/");
  if (item.part > 1) url.searchParams.set("p", String(item.part));
  return url.href;
}

function embedSource(item) {
  if (item.youtubeId) return "https://www.youtube.com/embed/" + item.youtubeId + "?playsinline=1&autoplay=0";
  const url = new URL("https://player.bilibili.com/player.html");
  url.search = new URLSearchParams({ bvid: item.bvid, autoplay: "0", danmaku: "0", poster: "1" });
  if (item.part > 1) url.searchParams.set("p", String(item.part));
  return url.href;
}

function viewLabel(views) {
  if (views == null) return "";
  return (views >= 10000 ? Number((views / 10000).toFixed(1)) + " 万" : views) + " 播放";
}

function platformQuery(phrase) {
  const url = new URL("https://search.bilibili.com/video");
  url.search = new URLSearchParams({
    keyword: /asmr/i.test(phrase) ? phrase : ["ASMR", phrase].filter(Boolean).join(" "),
    order: "click"
  });
  return url.href;
}

function makeElement(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function createCover(item, isMain = false) {
  const cover = makeElement("span", "cover cover-" + (item.thumbnailStyle || item.slug));
  cover.setAttribute("aria-hidden", "true");
  const design = makeElement("span", "texture");
  design.append(makeElement("i"), makeElement("i"), makeElement("i"));
  cover.append(design);
  const source = document.createElement("img");
  source.className = "source-cover";
  source.alt = "";
  source.decoding = "async";
  source.loading = isMain ? "eager" : "lazy";
  source.referrerPolicy = "no-referrer";
  const urls = item.youtubeId
    ? ["/api/covers/youtube/" + encodeURIComponent(item.youtubeId),
      `https://i.ytimg.com/vi/${item.youtubeId}/hqdefault.jpg`]
    : [item.thumbnail || episodes.find(episode => episode.bvid === item.bvid)?.thumbnail,
      item.bvid && "/api/covers/bilibili/" + encodeURIComponent(item.bvid)];
  const [primary, fallback] = urls.filter(Boolean);
  if (primary) {
    let retryWith = fallback;
    source.addEventListener("load", () => source.classList.add("is-ready"), { once: true });
    source.addEventListener("error", () => {
      if (!retryWith) {
        source.remove();
        return;
      }
      source.src = retryWith;
      retryWith = null;
    });
    source.src = primary;
    cover.append(source);
  }
  return cover;
}

function searchableLibrary() {
  return [...storedEntries, ...episodes, ...[...favorites.values()].filter(item => item.imported && !item.entryId)];
}

function rememberDirectory() {
  const url = directoryUrl();
  url.hash = location.hash;
  history.replaceState(history.state, "", url);
}

function resetCatalogBatch() {
  const hadOffset = catalogOffset > 0;
  catalogOffset = 0;
  renderCatalog();
  if (hadOffset) rememberDirectory();
}

function renderFilters() {
  const categories = ["全部", ...tagNames.filter(tag => catalogView !== "collection" || collectionTags.has(tag))];
  if (!categories.includes(category)) category = "全部";
  filters.replaceChildren(...categories.map(name => {
    const button = makeElement("button", "filter", name);
    button.type = "button";
    button.setAttribute("aria-pressed", String(name === category));
    button.addEventListener("click", () => {
      category = name;
      for (const filter of filters.children) filter.setAttribute("aria-pressed", String(filter === button));
      resetCatalogBatch();
    });
    return button;
  }));
}

function renderCatalog() {
  const phrase = search.value.trim();
  const terms = phrase.replace(new RegExp(earLickingTerms, "gi"), "舔耳")
    .replace(new RegExp(cosplayTerms, "gi"), "Cosplay")
    .toLowerCase().split(/[\s,，、]+/).filter(Boolean);
  el("platform-search").href = platformQuery(phrase);
  const youtubeSearch = new URL("https://www.youtube.com/results");
  youtubeSearch.searchParams.set("search_query", /asmr/i.test(phrase) ? phrase : ["ASMR", phrase].filter(Boolean).join(" "));
  el("youtube-search").href = youtubeSearch.href;
  const collectionView = catalogView === "collection";
  const platformFilter = el("platform-filter").value;
  const list = collectionView ? episodes.filter(item => item.collectionTag) : searchableLibrary();
  const scores = new Map((rankings?.[catalogView] ?? []).map(item => [item.key, item.opens]));
  const ranked = isRankingView();
  const matching = list.filter(item => {
    const keywords = ["ASMR", item.title, item.originalTitle, item.category, item.creator, item.detail, platform(item),
      accessNames[item.access], ...(item.tags || [])].join(" ").toLowerCase();
    return (!ranked || scores.has(episodeKey(item))) &&
      (category === "全部" || (collectionView ? item.collectionTag === category : (item.tags || []).includes(category))) &&
      (platformFilter === "all" || platformFilter === (item.youtubeId ? "youtube" : "bilibili")) &&
      (!favoritesOnly.checked || favorites.has(episodeKey(item))) && terms.every(word => keywords.includes(word));
  });
  if (ranked) matching.sort((a, b) => scores.get(episodeKey(b)) - scores.get(episodeKey(a)));
  else if (sort.value === "popular") matching.sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  else if (sort.value === "original") matching.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const rotating = !ranked && !favoritesOnly.checked;
  const seen = new Set();
  const pool = rotating ? matching.filter(item => {
    const key = videoKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }) : matching;
  const canRotate = rotating && pool.length > catalogBatchSize;
  const restoringBatch = rotating && !catalogReady && catalogOffset > 0;
  const start = canRotate ? catalogOffset % pool.length : 0;
  if (rotating && catalogReady) catalogOffset = start;
  nextCatalogOffset = canRotate && catalogReady ? (start + catalogBatchSize) % pool.length : null;
  el("next-catalog-batch").hidden = nextCatalogOffset === null;

  // Read forward through the same pool. Wrap only after its last unseen item.
  const visible = restoringBatch ? [] : canRotate
    ? Array.from({ length: catalogBatchSize }, (_, index) => pool[(start + index) % pool.length])
    : pool;
  const rankedKeys = [...scores.keys()];
  const rows = visible.map(item => {
    const link = makeElement("a", ranked ? "sound ranked-sound" : "sound");
    link.href = pageFor(item, true).href;
    const info = makeElement("span", "sound-info");
    info.append(makeElement("strong", "", item.title),
      makeElement("small", "", [platform(item), ...(item.tags ?? []).slice(0, 2), item.duration,
        item.visibility === "private" ? "私有" : "", ranked ? scores.get(episodeKey(item)) + " 次打开" : ""].filter(Boolean).join(" · ")));
    if (ranked) link.append(makeElement("span", "rank-position", String(rankedKeys.indexOf(episodeKey(item)) + 1)));
    link.append(createCover(item), info);
    return link;
  });
  let emptyMessage = "这组筛选条件下暂无作品。";
  if (restoringBatch) emptyMessage = "正在恢复这批作品…";
  else if (ranked && !rankings) emptyMessage = rankingFailed ? "榜单暂不可用，请稍后重试。" : "正在读取榜单…";
  else if (ranked && !scores.size) emptyMessage = "暂时没有记录。打开站内播放器后会开始累计。";
  else if (favoritesOnly.checked && !favorites.size) emptyMessage = "还没有收藏。打开作品后，点击「收藏」即可收录到这里。";
  results.classList.toggle("ranked-catalog", ranked);
  results.replaceChildren(...(rows.length ? rows : [makeElement("p", "empty", emptyMessage)]));
  el("ranking-note").hidden = !ranked;
  el("ranking-note").textContent = catalogView === "week" ? "近 7 天的站内播放器打开数，同一人每天每条计一次。"
    : "近 30 天的站内播放器打开数，同一人每天每条计一次。";
  el("browse-options").hidden = ranked;
  el("views-note").hidden = ranked;
  el("result-count").textContent = restoringBatch ? "" : rows.length + (canRotate ? " / " + pool.length : "") + " 条";
  const activeNav = ranked ? "rankings-nav" : favoritesOnly.checked ? "favorites-nav" : "discover-nav";
  for (const link of document.querySelectorAll(".nav-link")) {
    if (link.id === activeNav) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
  el("browse-title").textContent = favoritesOnly.checked ? "我的收藏" : "声音目录";
  el("status").textContent = restoringBatch ? emptyMessage : canRotate
    ? "从第 " + (start + 1) + " 条起显示 " + rows.length + " 条作品，共 " + pool.length + " 条。"
    : "找到 " + rows.length + " 条声音";
}

function resetPlayer(restoreFocus = false) {
  const button = makeElement("button", "placeholder");
  button.type = "button";
  button.setAttribute("aria-label", "加载" + platform(current) + "播放器");
  const callToAction = makeElement("span", "play-cta");
  callToAction.append(makeElement("span", "play-disc"), makeElement("span", "play-label", "加载播放器"));
  button.append(createCover(current, true), callToAction);
  button.addEventListener("click", loadPlayer);
  player.replaceChildren(button);
  el("unload").hidden = true;
  el("playback-note").hidden = true;
  if (restoreFocus) button.focus();
}

function loadPlayer() {
  const iframe = document.createElement("iframe");
  iframe.title = current.title + " · " + platform(current) + "播放器";
  iframe.allow = "fullscreen; picture-in-picture; encrypted-media";
  iframe.allowFullscreen = true;
  iframe.referrerPolicy = "strict-origin-when-cross-origin";
  iframe.src = embedSource(current);
  player.replaceChildren(iframe);
  el("unload").hidden = false;
  el("playback-note").hidden = false;
  el("status").textContent = "已打开" + platform(current) + "播放器，请在播放器内点击播放。";
  iframe.focus();
  window.dispatchEvent(new CustomEvent("night:player-open", { detail: current }));
}

function renderFavorite() {
  const saved = favorites.has(episodeKey(current));
  favorite.hidden = current.visibility === "private";
  favorite.textContent = saved ? "已收藏" : "收藏";
  favorite.setAttribute("aria-pressed", String(saved));
}

function showEpisode(item) {
  el("edit-entry").hidden = !admin || !item.entryId;
  el("save-current").hidden = !admin || Boolean(item.entryId);
  if (current === item) return;
  current = item;
  document.title = item.title + " · 夜栖";
  el("episode-title").textContent = item.title;
  el("episode-details").textContent = [item.detail, ...(item.tags?.length ? item.tags : [item.category]), item.duration, accessNames[item.access],
    item.visibility === "private" ? "私有" : "", viewLabel(item.views)].filter(Boolean).join(" · ");
  const note = el("entry-note");
  note.textContent = item.notes ? "私人备注 · " + item.notes : "";
  note.hidden = !item.notes;
  el("episode-actions").hidden = false;
  el("episode-player-content").hidden = false;
  share.hidden = item.visibility === "private";
  el("source").href = episodeSource(item);
  el("attribution").textContent = [item.creator, platform(item)].filter(Boolean).join(" · ");
  player.classList.toggle("player-youtube", Boolean(item.youtubeId));
  renderFavorite();
  resetPlayer();
}

function fromLocation() {
  const entryId = locationParams.get("entry");
  if (entryId !== null) return storedEntries.find(item => item.entryId === entryId);
  const youtubeId = locationParams.get("youtube");
  const bvid = locationParams.get("bvid");
  const ref = isYouTubeId(youtubeId) ? { youtubeId }
    : /^BV[A-Za-z0-9]{10}$/.test(bvid ?? "") ? { bvid, part: videoPart(locationParams.get("p")) } : null;
  if (ref) {
    const key = episodeKey(ref);
    if (current && episodeKey(current) === key) return current;
    return resolveEpisode(ref, readNavigationState(importTitlePrefix + key) || "");
  }
  return episodes.find(item => item.slug === locationParams.get("sound"));
}

function setCollectionStatus(message) {
  const status = el("collection-status");
  status.textContent = message;
  status.hidden = !message;
}

function showLocation() {
  const item = fromLocation();
  if (item) {
    showEpisode(item);
    showNavigationNotice(episodeKey(item));
    return;
  }
  current = undefined;
  document.title = "找不到作品 · 夜栖";
  el("episode-title").textContent = "找不到这条作品";
  el("episode-details").textContent = "链接可能已失效，或这条收录暂不可访问。";
  el("entry-note").hidden = true;
  el("episode-actions").hidden = true;
  el("episode-player-content").hidden = true;
  player.replaceChildren();
}

async function requestJson(path, options = {}) {
  const response = await fetch(path, options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "资源库暂时不可用，请稍后重试。");
  return result;
}

function libraryRequest(path = "", options = {}) {
  return requestJson("/api/library" + path, options);
}

async function loadLibrary() {
  try {
    const payload = await libraryRequest();
    admin = payload.viewer.admin;
    storedEntries = payload.items.map(entryToEpisode);
    if (watchPage) {
      showLocation();
    } else {
      el("new-entry").hidden = !admin;
      window.dispatchEvent(new Event("night:library"));
    }
  } catch {
    if (watchPage && !current) {
      el("episode-title").textContent = "暂时无法打开这条作品";
      el("episode-details").textContent = "云端收录暂时无法加载，请稍后重试。";
    } else if (!watchPage) {
      setCollectionStatus("云端收录暂时无法加载。你仍可查看示例和本机收藏。");
    }
  } finally {
    if (!watchPage) {
      catalogReady = true;
      renderCatalog();
    }
  }
}

function openEntry(item = null) {
  if (!admin) return;
  editingEntry = item?.entryId ? item : null;
  entryForm.reset();
  const fields = entryForm.elements;
  fields.namedItem("url").disabled = !!editingEntry;
  el("metadata-controls").hidden = !!editingEntry;
  el("metadata-status").textContent = "";
  if (item) {
    fields.namedItem("url").value = episodeSource(item);
    fields.namedItem("title").value = item.title.startsWith("B 站视频") || item.title === "YouTube 视频" ? "" : item.title;
    for (const name of ["creator", "category", "duration", "notes", "access", "visibility"]) {
      if (item[name] != null) fields.namedItem(name).value = item[name];
    }
    for (const checkbox of el("entry-tags").querySelectorAll("input")) checkbox.checked = (item.tags || []).includes(checkbox.value);
  }
  el("entry-heading").textContent = editingEntry ? "编辑收录" : "新建收录";
  el("remove-entry").hidden = !editingEntry;
  entryError.hidden = true;
  entryDialog.showModal();
  fields.namedItem(editingEntry ? "title" : "url").focus();
}

function entryMessage(message) {
  entryError.textContent = message;
  entryError.hidden = false;
}

function setSaving(saving) {
  el("save-entry").disabled = saving;
  el("remove-entry").disabled = saving;
  el("close-entry").disabled = saving;
}

el("new-entry")?.addEventListener("click", () => openEntry());
el("save-current")?.addEventListener("click", () => openEntry(current));
el("edit-entry")?.addEventListener("click", () => openEntry(current));
el("close-entry").addEventListener("click", () => entryDialog.close());
entryDialog.addEventListener("cancel", event => {
  if (el("save-entry").disabled) event.preventDefault();
});

entryForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!admin || el("save-entry").disabled) return;
  entryError.hidden = true;
  const { url, ...fields } = Object.fromEntries(new FormData(entryForm));
  fields.tags = new FormData(entryForm).getAll("tags");
  if (!editingEntry) {
    const parsed = parseVideo(url);
    if (!parsed) {
      entryMessage("请输入 B 站视频地址、BV 号或 YouTube 视频链接。");
      entryForm.elements.namedItem("url").focus();
      return;
    }
    fields.platform = parsed.youtubeId ? "youtube" : "bilibili";
    fields.videoId = parsed.youtubeId || parsed.bvid;
    fields.part = parsed.part || 1;
  }
  setSaving(true);
  try {
    const path = editingEntry ? "/" + editingEntry.entryId : "";
    const result = await libraryRequest(path, {
      method: editingEntry ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    });
    const item = entryToEpisode(result.item);
    const message = item.visibility === "private" ? "已保存为私有收录。" : "已保存。站点访客可以看到此收录。";
    entryDialog.close();
    if (editingEntry) {
      storedEntries = storedEntries.map(entry => entry.entryId === item.entryId ? item : entry);
      showEpisode(item);
      setCollectionStatus(message);
    } else {
      saveNavigationState(noticeKey, { key: episodeKey(item), message });
      location.assign(pageFor(item, true).href);
    }
  } catch (error) {
    entryMessage(error.message);
  } finally {
    setSaving(false);
  }
});

el("remove-entry").addEventListener("click", async () => {
  if (!admin || !editingEntry || el("remove-entry").disabled ||
      !window.confirm("确定移除这条收录？此操作会删除标题、可见性和私人备注。")) return;
  const id = editingEntry.entryId;
  setSaving(true);
  try {
    await libraryRequest("/" + id, { method: "DELETE" });
    entryDialog.close();
    saveNavigationState(noticeKey, { key: "directory", message: "已移除收录。" });
    location.replace(directoryUrl().href);
  } catch (error) {
    entryMessage(error.message);
  } finally {
    setSaving(false);
  }
});

if (!watchPage) {
  const platformFilter = el("platform-filter");
  const source = locationParams.get("platform");
  const order = locationParams.get("sort");
  if (["bilibili", "youtube"].includes(source)) platformFilter.value = source;
  if (["popular", "original"].includes(order)) sort.value = order;
  search.value = locationParams.get("q") || "";
  favoritesOnly.checked = locationParams.get("favorites") === "1";
  search.addEventListener("input", resetCatalogBatch);
  search.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing || isRankingView()) return;
    event.preventDefault();
    el(platformFilter.value === "youtube" ? "youtube-search" : "platform-search").click();
  });
  sort.addEventListener("change", resetCatalogBatch);
  platformFilter.addEventListener("change", resetCatalogBatch);
  favoritesOnly.addEventListener("change", () => {
    if (favoritesOnly.checked) {
      setCatalogView("all");
      renderFilters();
      filters.querySelector("button").click();
      rememberDirectory();
    } else resetCatalogBatch();
  });
  el("next-catalog-batch").addEventListener("click", () => {
    if (nextCatalogOffset === null) return;
    catalogOffset = nextCatalogOffset;
    renderCatalog();
    rememberDirectory();
  });
}
favorite?.addEventListener("click", () => {
  if (!current || current.visibility === "private") return;
  const key = episodeKey(current);
  const next = readFavorites();
  const adding = !favorites.has(key);
  if (adding) next.set(key, current.entryId ? { entryId: current.entryId } : current);
  else next.delete(key);
  try {
    localStorage.setItem(favoritesKey, JSON.stringify([...next.values()]));
  } catch {
    el("favorite-error").hidden = false;
    return;
  }
  el("favorite-error").hidden = true;
  favorites = next;
  renderFavorite();
  el("status").textContent = adding ? "已收藏到当前浏览器。" : "已取消收藏。";
});
function refreshFavorites() {
  favorites = readFavorites();
  if (!watchPage) renderCatalog();
  else if (current) renderFavorite();
}

window.addEventListener("storage", event => {
  if (event.key === favoritesKey || event.key === null) refreshFavorites();
});
window.addEventListener("pageshow", event => {
  if (!event.persisted) return;
  refreshFavorites();
  loadLibrary();
});
el("unload")?.addEventListener("click", () => resetPlayer(true));
el("open-import").addEventListener("click", () => {
  importError.hidden = true;
  importInput.removeAttribute("aria-invalid");
  importInput.value = "";
  el("import-name").value = "";
  importDialog.showModal();
  importInput.focus();
});
el("close-import").addEventListener("click", () => importDialog.close());
importInput.addEventListener("input", () => {
  importError.hidden = true;
  importInput.removeAttribute("aria-invalid");
});
el("import-form").addEventListener("submit", event => {
  event.preventDefault();
  const ref = parseVideo(importInput.value);
  if (!ref) {
    importError.textContent = "请输入完整的 bilibili.com 视频地址、BV 号或 YouTube 视频链接。B 站短链接可先在原站打开。";
    importError.hidden = false;
    importInput.setAttribute("aria-invalid", "true");
    importInput.focus();
    return;
  }
  const item = resolveEpisode(ref, el("import-name").value.trim());
  if (item.imported) saveNavigationState(importTitlePrefix + episodeKey(item), item.title);
  importDialog.close();
  location.assign(pageFor(item, true).href);
});

share?.addEventListener("click", async () => {
  if (!current || current.visibility === "private") return;
  const url = pageFor(current).href;
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    const link = el("manual-link");
    link.value = url;
    el("share-dialog").showModal();
    link.select();
    return;
  }
  share.textContent = "链接已复制";
  el("status").textContent = "已复制这条声音的链接。";
  clearTimeout(shareTimer);
  shareTimer = setTimeout(() => { share.textContent = "复制分享链接"; }, 1800);
});

el("entry-categories").replaceChildren(...tagNames.map(name => {
  const option = document.createElement("option");
  option.value = name;
  return option;
}));
if (watchPage) {
  el("back-to-catalog").href = directoryUrl().href;
  if (!locationParams.has("entry")) showLocation();
} else {
  renderFilters();
  renderCatalog();
  showNavigationNotice("directory");
}
loadLibrary();
