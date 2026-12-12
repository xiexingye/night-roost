package com.nightroost;

import com.fasterxml.jackson.databind.*;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.stereotype.Component;

import java.io.IOException;
import java.util.*;

@Component
class Inputs {
    private final ObjectMapper json;
    private final Catalog catalog;

    Inputs(ObjectMapper json, Catalog catalog) {
        this.json = json;
        this.catalog = catalog;
    }

    JsonNode body(HttpServletRequest request) {
        if (request.getContentType() == null
                || !request.getContentType().split(";")[0].equalsIgnoreCase("application/json"))
            throw ApiError.invalid();
        try {
            byte[] bytes = request.getInputStream().readNBytes(16385);
            if (bytes.length > 16384) throw ApiError.invalid();
            JsonNode body =
                    json.reader()
                            .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                            .readTree(bytes);
            if (!body.isObject()) throw ApiError.invalid();
            return body;
        } catch (IOException e) {
            throw ApiError.invalid();
        }
    }

    static String field(JsonNode node, String key, int limit, String fallback) {
        var value = node.get(key);
        if (value == null && fallback != null) return fallback;
        if (value == null || !value.isTextual() || value.textValue().length() > limit)
            throw ApiError.invalid();
        return value.textValue().strip();
    }

    record Source(String platform, String videoId, int part) {
        boolean youtube() {
            return platform.equals("youtube");
        }

        boolean valid() {
            return (youtube() && videoId.matches("[A-Za-z0-9_-]{11}") && part == 1)
                    || (platform.equals("bilibili")
                            && videoId.matches("BV[A-Za-z0-9]{10}")
                            && part > 0
                            && part <= 100000);
        }

        String key() {
            return platform + ":" + videoId + (youtube() ? "" : ":" + part);
        }
    }

    static Source source(JsonNode data) {
        JsonNode part = data.path("part");
        if (!part.isMissingNode() && (!part.isIntegralNumber() || !part.canConvertToInt()))
            throw ApiError.invalid();
        Source s =
                new Source(
                        data.path("platform").asText(""),
                        data.path("videoId").asText(""),
                        part.asInt(1));
        if (!data.path("videoId").isTextual() || !s.valid()) throw ApiError.invalid();
        return s;
    }

    record Metadata(
            String title,
            String creator,
            String category,
            String duration,
            String access,
            String visibility,
            String notes,
            String tags) {}

    Metadata metadata(JsonNode node, boolean patch) {
        String title = field(node, "title", 120, null),
                category = field(node, "category", 30, ""),
                duration = field(node, "duration", 11, ""),
                access = field(node, "access", 10, "unknown"),
                visibility = field(node, "visibility", 8, "private");
        if (title.isEmpty()
                || (!duration.isEmpty() && !duration.matches("(?:\\d{1,3}:)?\\d{1,3}:[0-5]\\d"))
                || !Set.of("unknown", "free", "preview", "paid").contains(access)
                || !Set.of("public", "private").contains(visibility)) throw ApiError.invalid();
        List<String> tags =
                node.has("tags")
                        ? catalog.clean(node.get("tags"))
                        : patch ? null : catalog.suggest(title + " " + category);
        return new Metadata(
                title,
                field(node, "creator", 80, ""),
                category.isEmpty() ? "未分类" : category,
                duration,
                access,
                visibility,
                field(node, "notes", 1000, ""),
                tags == null ? null : json.valueToTree(tags).toString());
    }
}
