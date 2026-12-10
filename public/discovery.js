"use strict";

const dailyCards = el("daily-cards");
const daily = dailyCards?.closest(".daily");
const carouselMotion = matchMedia("(prefers-reduced-motion: reduce)");
const jsonOptions = data => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
let autoScroll = !carouselMotion.matches;
let dailySignature = "";
let rankingRequest;

function setCatalogView(view) {
  catalogView = view;
  for (const button of document.querySelectorAll("[data-catalog-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.catalogView === view));
  }
}

function refreshRankings() {
  if (rankingRequest) return rankingRequest;
  rankingRequest = requestJson("/api/rankings").then(result => {
    rankings = result;
    rankingFailed = false;
  }).catch(() => {
    rankingFailed = true;
  }).finally(() => {
    rankingRequest = undefined;
    if (isRankingView()) renderCatalog();
  });
  return rankingRequest;
}

function videoLink(item, className) {
  const link = makeElement("a", className);
  link.href = pageFor(item, true).href;
  return link;
}

function syncCarousel() {
  const cards = [...dailyCards.children];
  const left = dailyCards.getBoundingClientRect().left;
  const right = left + dailyCards.clientWidth;
  const visible = cards.filter(card => {
    const box = card.getBoundingClientRect();
    return Math.min(box.right, right) - Math.max(box.left, left) > box.width / 2;
  });
  const first = cards.indexOf(visible[0]) + 1;
  const last = cards.indexOf(visible.at(-1)) + 1;
  el("daily-position").textContent = first ? (first === last ? first : first + "–" + last) + " / " + cards.length : "";
  const disabled = dailyCards.scrollWidth <= dailyCards.clientWidth + 2;
  el("daily-auto").hidden = disabled || carouselMotion.matches;
  el("daily-auto").textContent = autoScroll ? "暂停轮播" : "继续轮播";
}

function scrollDaily() {
  const first = dailyCards.firstElementChild;
  if (!first) return;
  const end = dailyCards.scrollWidth - dailyCards.clientWidth;
  const style = getComputedStyle(dailyCards);
  const step = first.getBoundingClientRect().width + parseFloat(style.columnGap);
  if (end < 2) return;
  const from = dailyCards.scrollLeft;
  const left = from >= end - 4 ? 0 : from + step;
  dailyCards.scrollTo({ left, behavior: carouselMotion.matches ? "instant" : "smooth" });
}

function renderDaily() {
  const day = Math.floor((Date.now() + 8 * 60 * 60 * 1000) / 86400000);
  const pool = [...storedEntries.filter(item => item.visibility === "public"), ...episodes];
  daily.hidden = pool.length === 0;
  if (daily.hidden) return;
  const offset = day % pool.length;
  const rotated = pool.slice(offset).concat(pool.slice(0, offset));
  const distinct = new Map();
  for (const item of rotated) {
    const key = videoKey(item);
    if (!distinct.has(key)) distinct.set(key, item);
  }
  const distinctItems = [...distinct.values()];
  const picks = [];
  const labels = new Set();
  for (const item of distinctItems) {
    const label = item.tags?.[0] ?? item.category;
    if (labels.has(label)) continue;
    labels.add(label);
    picks.push(item);
    if (picks.length === 5) break;
  }
  picks.push(...distinctItems.filter(item => !picks.includes(item)).slice(0, 5 - picks.length));
  if (!picks.some(item => item.youtubeId)) {
    const youtube = distinctItems.find(item => item.youtubeId);
    if (youtube) picks[picks.length - 1] = youtube;
  }
  const signature = day + ":" + picks.map(item => episodeKey(item) + ":" + item.title + ":" + item.tags?.join(",")).join("|");
  if (signature === dailySignature) return;
  dailySignature = signature;
  el("daily-date").textContent = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "Asia/Shanghai" }).format(new Date());
  dailyCards.replaceChildren(...picks.map(item => {
    const link = videoLink(item, "daily-card");
    const content = makeElement("span", "daily-card-content");
    content.append(makeElement("small", "daily-meta", [platform(item), item.tags?.[0], item.duration].filter(Boolean).join(" · ")),
      makeElement("strong", "", item.title));
    link.append(createCover(item), content);
    return link;
  }));
  dailyCards.scrollLeft = 0;
  syncCarousel();
}

if (dailyCards) {
  el("daily-auto").addEventListener("click", () => {
    autoScroll = !autoScroll;
    syncCarousel();
  });
  carouselMotion.addEventListener("change", () => {
    autoScroll = !carouselMotion.matches;
    syncCarousel();
  });
  dailyCards.addEventListener("scroll", syncCarousel, { passive: true });
  new ResizeObserver(syncCarousel).observe(dailyCards);
  window.addEventListener("night:library", renderDaily);
  renderDaily();
  setInterval(() => {
    if (!document.hidden) {
      renderDaily();
      if (autoScroll && !daily.matches(":hover, :focus-within")) scrollDaily();
    }
  }, 8500);

  for (const button of document.querySelectorAll("[data-catalog-view]")) {
    if (button.dataset.catalogView === "collection") button.hidden = !collectionTags.size;
    button.addEventListener("click", () => {
      setCatalogView(button.dataset.catalogView);
      favoritesOnly.checked = false;
      search.value = "";
      category = "全部";
      el("platform-filter").value = "all";
      renderFilters();
      resetCatalogBatch();
      rememberDirectory();
      if (isRankingView()) refreshRankings();
    });
  }
  setCatalogView(catalogView);
  if (isRankingView()) refreshRankings();
  window.addEventListener("pageshow", event => {
    if (event.persisted && isRankingView()) refreshRankings();
  });
}

window.addEventListener("night:player-open", async ({ detail: item }) => {
  if (item.visibility === "private" || (item.imported && !item.entryId)) return;
  try {
    await fetch("/api/rankings", { ...jsonOptions({ key: episodeKey(item) }), keepalive: true });
  } catch {
    // A statistics request must never interrupt listening.
  }
});

const preferenceForm = el("preference-form");
const preferenceResults = el("preference-results");
preferenceForm?.addEventListener("submit", async event => {
  event.preventDefault();
  const submit = preferenceForm.querySelector("button");
  const query = el("preference-query").value.trim();
  if (!query) return;
  submit.disabled = true;
  preferenceResults.hidden = false;
  preferenceResults.textContent = "正在查找适合的作品…";
  try {
    const response = await requestJson("/api/recommendations", jsonOptions({ query }));
    const byKey = new Map(searchableLibrary().map(item => [episodeKey(item), item]));
    const picks = response.picks.flatMap(pick => {
      const item = byKey.get(pick.key);
      if (!item) return [];
      const link = videoLink(item, "recommendation-result");
      link.append(makeElement("strong", "", item.title), makeElement("small", "", platform(item) + " · " + pick.reason));
      return [link];
    });
    const mode = makeElement("p", "result-count", response.mode === "model" ? "千问推荐" : "站内标签匹配");
    const empty = "暂无作品满足这些条件，可以放宽时长或换一个触发音。";
    preferenceResults.replaceChildren(mode, ...(picks.length ? picks : [makeElement("p", "empty", empty)]));
  } catch {
    preferenceResults.textContent = "暂时无法读取推荐，请稍后重试。";
  } finally {
    submit.disabled = false;
  }
});

for (const [group, tags] of Object.entries(tagGroups)) {
  const section = makeElement("div", "tag-group");
  const options = makeElement("div", "tag-options");
  for (const tag of tags) {
    const label = makeElement("label", "");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "tags";
    checkbox.value = tag;
    label.append(checkbox, document.createTextNode(tag));
    options.append(label);
  }
  section.append(makeElement("span", "tag-group-label", group), options);
  el("entry-tags").append(section);
}

el("load-metadata").addEventListener("click", async event => {
  const button = event.currentTarget;
  const input = entryForm.elements.namedItem("url");
  const status = el("metadata-status");
  const url = input.value;
  const source = parseVideo(url);
  if (!source) {
    status.textContent = "请输入 B 站或 YouTube 视频链接。";
    input.focus();
    return;
  }
  button.disabled = true;
  status.textContent = "正在读取原站公开信息…";
  try {
    const data = await requestJson("/api/import-preview", jsonOptions({
      platform: source.youtubeId ? "youtube" : "bilibili", videoId: source.youtubeId || source.bvid, part: source.part || 1,
    }));
    if (!entryDialog.open || input.value !== url || editingEntry) return;
    for (const name of ["title", "creator", "duration"]) {
      const field = entryForm.elements.namedItem(name);
      if (!field.value) field.value = data[name];
    }
    if (!el("entry-tags").querySelector("input:checked")) {
      for (const checkbox of el("entry-tags").querySelectorAll("input")) checkbox.checked = data.tags.includes(checkbox.value);
    }
    status.textContent = data.source === "catalog" ? "已填入夜栖目录中的信息，请确认标签。" : "已读取公开信息，请确认夜栖标签。";
  } catch (error) {
    if (entryDialog.open && input.value === url) status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
