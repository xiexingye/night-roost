package com.nightroost;

import com.fasterxml.jackson.databind.JsonNode;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.net.URI;
import java.util.*;

@RestController
class Providers {
    private static final String BILI = "https://api.bilibili.com/x/web-interface/view?bvid=";
    private final Upstream upstream;
    private final Inputs inputs;
    private final Catalog catalog;

    Providers(Upstream upstream, Inputs inputs, Catalog catalog) {
        this.upstream = upstream;
        this.inputs = inputs;
        this.catalog = catalog;
    }

    private JsonNode bili(String id) throws IOException {
        JsonNode reply = upstream.metadata(BILI + id);
        if (reply.path("code").asInt(-1) != 0 || !reply.path("data").isObject())
            throw new IOException();
        return reply.get("data");
    }

    private static String clip(String text, int limit) {
        return text.substring(0, Math.min(text.length(), limit));
    }

    @PostMapping("/api/import-preview")
    Map<String, ?> preview(HttpServletRequest req) {
        AccessFilter.requireAdmin(req);
        var src = Inputs.source(inputs.body(req));
        try {
            if (src.youtube()) {
                var info =
                        upstream.metadata(
                                "https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D"
                                        + src.videoId()
                                        + "&format=json");
                String title = info.path("title").asText("");
                if (title.isBlank()) throw new IOException();
                return Map.of(
                        "title",
                        clip(title, 120),
                        "creator",
                        clip(info.path("author_name").asText(""), 80),
                        "duration",
                        "",
                        "tags",
                        catalog.suggest(title));
            }
            var data = bili(src.videoId());
            String title = data.path("title").asText("");
            if (title.isBlank()) throw new IOException();
            JsonNode page = null;
            for (var part : data.path("pages"))
                if (part.path("page").asInt() == src.part()) page = part;
            if (page == null && src.part() > 1) throw new ApiError(404, "没有找到这个分集，请检查分集号。");
            if (page != null
                    && data.path("pages").size() > 1
                    && !page.path("part").asText("").isBlank())
                title += " · " + page.get("part").asText();
            int seconds = data.path("duration").asInt();
            if (page != null) seconds = page.path("duration").asInt(seconds);
            String duration =
                    seconds <= 0
                            ? ""
                            : String.format(Locale.ROOT, "%d:%02d", seconds / 60, seconds % 60);
            return Map.of(
                    "title",
                    clip(title, 120),
                    "creator",
                    clip(data.at("/owner/name").asText(""), 80),
                    "duration",
                    duration,
                    "tags",
                    catalog.suggest(title + " " + clip(data.path("desc").asText(""), 300)));
        } catch (IOException ex) {
            JsonNode cached = catalog.entries.get(src.key());
            if (cached != null)
                return Map.of(
                        "title",
                        cached.get("title"),
                        "creator",
                        cached.get("creator"),
                        "duration",
                        cached.path("duration").asText(""),
                        "tags",
                        cached.get("tags"),
                        "source",
                        "catalog");
            throw new ApiError(502, "原平台暂未返回公开信息，可以手动补录标题与标签。");
        }
    }

    @GetMapping("/api/covers/{platform}/{id}")
    ResponseEntity<?> cover(@PathVariable String platform, @PathVariable String id) {
        var source = new Inputs.Source(platform, id, 1);
        if (!source.valid()) return ResponseEntity.notFound().build();
        try {
            if (source.youtube()) {
                var bytes = upstream.jpeg("https://i.ytimg.com/vi/" + id + "/hqdefault.jpg");
                return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG).body(bytes);
            }
            URI pic = URI.create(bili(id).path("pic").asText());
            if (pic.getHost() != null
                    && Set.of("http", "https").contains(pic.getScheme())
                    && Set.of("i0.hdslb.com", "i1.hdslb.com", "i2.hdslb.com")
                            .contains(pic.getHost())
                    && pic.getUserInfo() == null
                    && pic.getPort() == -1
                    && pic.getRawPath().startsWith("/bfs/")) {
                return ResponseEntity.status(302)
                        .location(
                                URI.create(
                                        "https://"
                                                + pic.getHost()
                                                + pic.getRawPath()
                                                + (pic.getRawQuery() == null
                                                        ? ""
                                                        : "?" + pic.getRawQuery())))
                        .build();
            }
        } catch (IOException | IllegalArgumentException ignored) {
            /* Frontend draws a fallback. */
        }
        return ResponseEntity.notFound().build();
    }
}
