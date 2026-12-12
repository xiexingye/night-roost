package com.nightroost;

import static java.nio.charset.StandardCharsets.UTF_8;

import jakarta.servlet.http.*;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.security.*;
import java.time.*;
import java.util.*;

@RestController
@RequestMapping("/api/rankings")
class Rankings {
    private final Inputs inputs;
    private final AccessFilter auth;
    private final JdbcTemplate db;
    private final Catalog catalog;
    private final Library library;
    private final Database engine;

    Rankings(
            Inputs inputs,
            AccessFilter auth,
            JdbcTemplate db,
            Catalog catalog,
            Library library,
            Database engine) {
        this.inputs = inputs;
        this.auth = auth;
        this.db = db;
        this.catalog = catalog;
        this.library = library;
        this.engine = engine;
    }

    static long today() {
        return LocalDate.now(ZoneOffset.ofHours(8)).toEpochDay();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void recordOpen(HttpServletRequest req, HttpServletResponse res)
            throws NoSuchAlgorithmException {
        String key = Inputs.field(inputs.body(req), "key", 50, null);
        if (!catalog.entries.containsKey(key)) {
            if (!key.startsWith("entry:")) throw ApiError.missing();
            library.get(key.substring(6), false);
        }
        String viewer = "admin";
        if (!AccessFilter.admin(req)) {
            String id = AccessFilter.cookie(req, "yq_viewer");
            if (!id.matches("[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}")) {
                id = UUID.randomUUID().toString();
                res.addHeader("Set-Cookie", auth.viewer(id).toString());
            }
            viewer = "guest:" + id;
        }
        long day = today();
        String digest =
                HexFormat.of()
                        .formatHex(
                                MessageDigest.getInstance("SHA-256")
                                        .digest((viewer + ":" + day).getBytes(UTF_8)));
        db.update(
                "INSERT INTO play_opens(day,source_key,viewer_key) VALUES(?,?,?) "
                        + (engine.mysql()
                                ? "ON DUPLICATE KEY UPDATE day=day"
                                : "ON CONFLICT DO NOTHING"),
                day,
                key,
                digest);
    }

    record Row(String key, int week, int month) {}

    record Rank(String key, int opens) {}

    @GetMapping
    Map<String, ?> board() {
        long day = today();
        Set<String> visible = new HashSet<>(catalog.entries.keySet());
        for (String id :
                db.queryForList(
                        "SELECT id FROM library_entries WHERE visibility='public'", String.class))
            visible.add("entry:" + id);
        var rows =
                db.query(
                        """
                        SELECT source_key,SUM(CASE WHEN day>=? THEN 1 ELSE 0 END), COUNT(*)
                        FROM play_opens WHERE day BETWEEN ? AND ? GROUP BY source_key
                        """,
                        (rs, i) -> new Row(rs.getString(1), rs.getInt(2), rs.getInt(3)),
                        day - 6,
                        day - 29,
                        day);
        rows.removeIf(row -> !visible.contains(row.key()));
        return Map.of("week", top(rows, true), "month", top(rows, false));
    }

    private List<Rank> top(List<Row> rows, boolean week) {
        return rows.stream()
                .map(r -> new Rank(r.key(), week ? r.week() : r.month()))
                .filter(r -> r.opens() > 0)
                .sorted(Comparator.comparingInt(Rank::opens).reversed().thenComparing(Rank::key))
                .limit(10)
                .toList();
    }
}
