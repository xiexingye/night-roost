package com.nightroost;

import com.fasterxml.jackson.databind.JsonNode;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
class Recommendations {
    private final IntentParser parser;
    private final Library library;
    private final Inputs inputs;
    private final Catalog catalog;

    Recommendations(IntentParser parser, Library library, Inputs inputs, Catalog catalog) {
        this.parser = parser;
        this.library = library;
        this.inputs = inputs;
        this.catalog = catalog;
    }

    record Pick(
            String key,
            String title,
            String creator,
            List<String> tags,
            String platform,
            String duration,
            double score,
            String reason) {}

    @PostMapping("/api/recommendations")
    Map<String, ?> recommend(HttpServletRequest request) {
        var field = inputs.body(request).path("query");
        String query = field.isTextual() ? field.textValue().strip() : "";
        if (query.isEmpty() || query.length() > 180) throw new ApiError(400, "请输入 1–180 字的声音偏好。");
        var parsed = parser.parse(query);
        var picks = new ArrayList<Pick>();
        for (var item : library.list(false))
            match(picks, "entry:" + item.get("id").asText(), item, parsed.intent());
        catalog.entries.forEach((key, item) -> match(picks, key, item, parsed.intent()));
        return Map.of(
                "mode",
                parsed.mode(),
                "picks",
                picks.stream()
                        .sorted(Comparator.comparingDouble(Pick::score).reversed())
                        .limit(5)
                        .toList());
    }

    private void match(List<Pick> picks, String key, JsonNode item, IntentParser.Intent intent) {
        String title = item.path("title").asText(),
                creator = item.path("creator").asText(""),
                platform =
                        item.path("platform")
                                .asText(item.hasNonNull("youtubeId") ? "youtube" : "bilibili"),
                duration = item.path("duration").asText("");
        if ((intent.platform() != null && !intent.platform().equals(platform))
                || (intent.free() && !"free".equals(item.path("access").asText()))
                || (intent.creator() != null
                        && !creator.toLowerCase(Locale.ROOT)
                                .contains(intent.creator().toLowerCase(Locale.ROOT)))) return;
        List<String> tags = new ArrayList<>();
        for (var tag : item.path("tags")) tags.add(tag.asText());
        if (tags.isEmpty())
            tags.addAll(catalog.suggest(title + " " + item.path("category").asText("")));
        if (!tags.containsAll(intent.required()) || !Collections.disjoint(tags, intent.excluded()))
            return;
        var common = intent.any().stream().filter(tags::contains).toList();
        if (!intent.any().isEmpty() && common.isEmpty()) return;
        Double minutes = null;
        if (duration.matches("[0-9]{1,3}(:[0-9]{1,3}){1,2}")) {
            double seconds = 0;
            for (String part : duration.split(":")) seconds = seconds * 60 + Integer.parseInt(part);
            minutes = seconds / 60;
        }
        if (intent.min() != null && (minutes == null || minutes < intent.min())) return;
        if (intent.max() != null && (minutes == null || minutes > intent.max())) return;
        var preferred = intent.preferred().stream().filter(tags::contains).toList();
        Set<String> reasons = new LinkedHashSet<>(common);
        reasons.addAll(intent.required());
        reasons.addAll(preferred);
        if (intent.free()) reasons.add("免费");
        if (intent.min() != null || intent.max() != null) reasons.add(duration);
        if (reasons.isEmpty()) reasons.addAll(tags);
        double bonus =
                minutes != null && intent.target() != null
                        ? 1 / (1 + Math.abs(minutes - intent.target()))
                        : 0;
        picks.add(
                new Pick(
                        key,
                        title,
                        creator,
                        tags,
                        platform,
                        duration,
                        common.size() * 2 + preferred.size() + bonus,
                        reasons.isEmpty() ? "站内已收录" : String.join(" · ", reasons)));
    }
}
