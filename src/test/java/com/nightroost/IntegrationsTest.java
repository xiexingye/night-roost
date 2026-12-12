package com.nightroost;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.*;

import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;

import java.io.IOException;
import java.net.URI;

class IntegrationsTest {
    final ObjectMapper mapper = new ObjectMapper();
    final Catalog catalog;
    String reply;
    String metadata;
    int chatCalls;

    final Upstream fake =
            new Upstream(mapper) {
                @Override
                JsonNode chat(URI uri, String key, Object body) throws IOException {
                    chatCalls++;
                    if (reply == null) throw new IOException("offline");
                    var response = mapper.createObjectNode();
                    response.putArray("choices")
                            .addObject()
                            .put("finish_reason", "stop")
                            .putObject("message")
                            .put("content", reply);
                    return response;
                }

                @Override
                JsonNode metadata(String url) throws IOException {
                    if (metadata == null) throw new IOException();
                    return mapper.readTree(metadata);
                }
            };

    IntegrationsTest() throws IOException {
        catalog = new Catalog(mapper, "");
    }

    @AfterEach
    void close() {
        fake.close();
    }

    @Test
    void validatedModelAndFallback() {
        var parser = new IntentParser(catalog, fake, mapper, "test", "", "");
        reply =
                """
{"requiredTags":["雨声"],"anyOfTags":[],"preferredTags":[],"excludedTags":["轻语"],
"platform":"youtube","freeOnly":true,"minMinutes":null,"maxMinutes":null,"targetMinutes":30,"creator":null}
""";
        var parsed = parser.parse("雨声");
        assertEquals("model", parsed.mode());
        assertEquals(30, parsed.intent().target());
        reply = reply.replace("雨声", "非法标签");
        assertEquals("tags", parser.parse("雨声").mode());
        reply = "{}";
        assertEquals("tags", parser.parse("雨声").mode());
        reply = null;
        assertEquals("tags", parser.parse("雨声").mode());
        var invalid =
                new IntentParser(
                        catalog,
                        fake,
                        mapper,
                        "test",
                        "https://example.invalid/compatible-mode/v1",
                        "");
        assertEquals("tags", invalid.parse("雨声").mode());
        assertEquals(4, chatCalls);
    }

    @Test
    void metadataAndCovers() {
        var api = new Providers(fake, new Inputs(mapper, catalog), catalog);
        var req = new MockHttpServletRequest();
        req.setAttribute("roost.admin", true);
        req.setContentType("application/json");
        req.setContent(
                "{\"platform\":\"bilibili\",\"videoId\":\"BV1234567890\",\"part\":2}".getBytes());
        metadata =
                """
                {"code":0,"data":{"pic":"http://i0.hdslb.com/bfs/cover.jpg","title":"环境音",
                "pages":[{"page":1},{"page":2,"part":"雨声","duration":125}]}}
                """;
        var result = api.preview(req);
        assertEquals("环境音 · 雨声", result.get("title"));
        assertEquals("2:05", result.get("duration"));
        assertEquals(
                "https://i0.hdslb.com/bfs/cover.jpg",
                api.cover("bilibili", "BV1234567890").getHeaders().getLocation().toString());
        metadata = metadata.replace("i0.hdslb.com", "example.invalid");
        assertEquals(404, api.cover("bilibili", "BV1234567890").getStatusCode().value());
    }
}
