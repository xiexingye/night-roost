package com.nightroost;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.*;

import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.net.URI;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.*;

@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "roost.origin=http://127.0.0.1:3000",
            "roost.password=abcdef0123456789abcdef0123456789",
            "roost.access=public",
            "roost.api-key=",
            "roost.catalog=",
            "roost.mysql=",
            "server.address=127.0.0.1"
        })
class WebTest {
    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry r) {
        String file = "target/test-" + UUID.randomUUID() + ".sqlite";
        r.add("roost.path", () -> file);
    }

    @Autowired ObjectMapper mapper;
    @Autowired JdbcTemplate db;
    @LocalServerPort int port;
    HttpClient client = HttpClient.newHttpClient();
    String admin;
    static final String ITEM =
            """
            {"title":"雨声","tags":["雨声","无人声"],"duration":"30:00","videoId":"abcdefghijk",
             "platform":"youtube","visibility":"public","notes":"私有信息"}
            """;

    @BeforeEach
    void login() throws Exception {
        db.update("DELETE FROM library_entries");
        db.update("DELETE FROM play_opens");
        var response = call("POST", "/admin", "password=abcdef0123456789abcdef0123456789", "");
        assertEquals(303, response.statusCode(), response.body());
        admin = cookie(response);
    }

    String cookie(HttpResponse<String> response) {
        return response.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
    }

    HttpResponse<String> call(String method, String path, String body, String cookie)
            throws Exception {
        var request =
                HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                        .header(
                                "Content-Type",
                                path.equals("/admin")
                                        ? "application/x-www-form-urlencoded"
                                        : "application/json")
                        .header("Origin", "http://127.0.0.1:3000")
                        .method(method, HttpRequest.BodyPublishers.ofString(body));
        if (!cookie.isEmpty()) request.header("Cookie", cookie);
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    JsonNode ok(String method, String path, String body, String cookie, int expected)
            throws Exception {
        var result = call(method, path, body, cookie);
        assertEquals(expected, result.statusCode(), result.body());
        return mapper.readTree(result.body());
    }

    String add() throws Exception {
        return ok("POST", "/api/library", ITEM, admin, 201).at("/item/id").asText();
    }

    @Test
    void crud() throws Exception {
        ok("POST", "/api/library", ITEM, "", 401);
        ok("POST", "/api/library", ITEM.replace("雨声", "坏标签"), admin, 400);
        String id = add(), path = "/api/library/" + id;
        ok("POST", "/api/library", ITEM, admin, 409);
        assertFalse(ok("GET", path, "", "", 200).get("item").has("notes"));
        assertEquals("私有信息", ok("GET", path, "", admin, 200).at("/item/notes").asText());
        var changed = ok("PATCH", path, "{\"title\":\"改名\"}", admin, 200);
        assertEquals("雨声", changed.at("/item/tags/0").asText());
        ok("GET", path, "", "", 404);
        assertEquals(0, ok("GET", "/api/library", "", "", 200).get("items").size());
        ok("DELETE", path, "", admin, 200);
        ok("GET", path, "", admin, 404);
    }

    @Test
    void simultaneousInsert() throws Exception {
        try (var exec = Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<Integer> write = () -> call("POST", "/api/library", ITEM, admin).statusCode();
            var results = exec.invokeAll(List.of(write, write));
            assertEquals(Set.of(201, 409), Set.of(results.get(0).get(), results.get(1).get()));
            assertEquals(
                    1, db.queryForObject("SELECT COUNT(*) FROM library_entries", Integer.class));
        }
    }

    @Test
    void dailyDedupAndRollingWindows() throws Exception {
        String key = "entry:" + add(), action = "{\"key\":\"" + key + "\"}";
        var first = call("POST", "/api/rankings", action, "");
        assertEquals(204, first.statusCode());
        assertEquals(204, call("POST", "/api/rankings", action, cookie(first)).statusCode());
        for (int age : List.of(6, 7, 29, 30))
            db.update(
                    "INSERT INTO play_opens(day,source_key,viewer_key) VALUES(?,?,?)",
                    Rankings.today() - age,
                    key,
                    "test");
        var board = ok("GET", "/api/rankings", "", "", 200);
        assertEquals(2, board.at("/week/0/opens").asInt());
        assertEquals(4, board.at("/month/0/opens").asInt());
    }

    @Test
    void pages() throws Exception {
        assertTrue(call("GET", "/", "", "").body().contains("data-page=\"directory\""));
        assertEquals(308, call("GET", "/?sound=example", "", "").statusCode());
        assertTrue(call("GET", "/watch", "", "").body().contains("data-page=\"watch\""));
        assertTrue(call("GET", "/catalog.js", "", "").body().contains("const episodes = "));
        assertEquals(200, call("GET", "/app.js", "", "").statusCode());
    }

    @AfterEach
    void close() {
        client.close();
    }

    @Test
    void fallbackExcludesPrivateAndHonorsTime() throws Exception {
        String id = add();
        String route = "/api/recommendations";
        var result = ok("POST", route, "{\"query\":\"30分钟以内的雨声，不要人声\"}", "", 200);
        assertEquals("tags", result.path("mode").asText());
        assertEquals("entry:" + id, result.at("/picks/0/key").asText());
        assertEquals(
                0, ok("POST", route, "{\"query\":\"10分钟以内的雨声\"}", "", 200).path("picks").size());
        ok(
                "PATCH",
                "/api/library/" + id,
                "{\"title\":\"雨声\",\"visibility\":\"private\"}",
                admin,
                200);
        assertEquals(0, ok("POST", route, "{\"query\":\"雨声\"}", admin, 200).path("picks").size());
        ok("POST", "/api/rankings", "{\"key\":\"entry:" + id + "\"}", admin, 404);
    }

    @Test
    void invalidInputAndOrigin() throws Exception {
        ok("POST", "/api/library", ITEM.replace("abcdefghijk", "bad"), admin, 400);
        ok("POST", "/api/library", "{}" + " ".repeat(17000), admin, 400);
        ok("POST", "/api/library", ITEM + "{}", admin, 400);
        ok("POST", "/api/import-preview", "{}", "", 401);
        ok("POST", "/api/import-preview", "{}", admin, 400);
        var req =
                HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/library"))
                        .header("Origin", "https://example.invalid")
                        .header("Cookie", admin)
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(ITEM))
                        .build();
        assertEquals(403, client.send(req, HttpResponse.BodyHandlers.ofString()).statusCode());
    }

    @Test
    void loginCookieAndLogout() throws Exception {
        assertEquals(401, call("POST", "/admin", "password=wrong", "").statusCode());
        assertFalse(
                ok("GET", "/api/library", "", admin + "x", 200).at("/viewer/admin").asBoolean());
        var out = call("POST", "/admin", "action=logout", admin);
        assertEquals(303, out.statusCode());
        assertTrue(out.headers().firstValue("Set-Cookie").orElseThrow().contains("Max-Age=0"));
    }
}
