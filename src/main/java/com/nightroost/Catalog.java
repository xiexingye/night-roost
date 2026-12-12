package com.nightroost;

import com.fasterxml.jackson.databind.*;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.file.Path;
import java.util.*;
import java.util.regex.Pattern;

@Component
class Catalog {
    final Map<String, JsonNode> entries = new LinkedHashMap<>();
    final Map<String, Pattern> patterns = new LinkedHashMap<>();
    private final String script;

    Catalog(ObjectMapper json, @Value("${roost.catalog}") String file) throws IOException {
        JsonNode data =
                file.isBlank()
                        ? json.readTree(
                                new ClassPathResource("catalog.json").getContentAsByteArray())
                        : json.readTree(Path.of(file).toFile());
        if (!data.isArray()) throw new IOException("Expected a JSON array in CATALOG_PATH");
        for (var item : data) {
            String key =
                    item.hasNonNull("youtubeId")
                            ? "youtube:" + item.get("youtubeId").asText()
                            : "bilibili:" + item.required("bvid").asText() + ":1";
            entries.putIfAbsent(key, item);
        }
        var rules = json.readTree(new ClassPathResource("taxonomy.json").getContentAsByteArray());
        var groups = rules.get("groups");
        var regex = rules.get("patterns");
        for (var group : groups)
            for (var tag : group) {
                String key = tag.asText();
                patterns.put(
                        key, Pattern.compile(regex.get(key).asText(), Pattern.CASE_INSENSITIVE));
            }
        script =
                "\"use strict\";\nconst episodes = "
                        + data
                        + ";\nconst tagGroups = "
                        + groups
                        + ";\nconst earLickingTerms = "
                        + regex.get("舔耳")
                        + ";\nconst cosplayTerms = "
                        + regex.get("Cosplay")
                        + ";\n";
    }

    String script() {
        return script;
    }

    List<String> suggest(String text) {
        var found = new ArrayList<String>();
        patterns.forEach(
                (tag, re) -> {
                    if (re.matcher(text).find()) found.add(tag);
                });
        if (found.contains("无人声")) found.remove("轻语");
        return found;
    }

    List<String> clean(JsonNode tags) {
        if (!tags.isArray() || tags.size() > patterns.size()) throw ApiError.invalid();
        Set<String> requested = new HashSet<>();
        for (var tag : tags) {
            if (!tag.isTextual() || !patterns.containsKey(tag.textValue()))
                throw ApiError.invalid();
            requested.add(tag.textValue());
        }
        return patterns.keySet().stream().filter(requested::contains).toList();
    }
}
