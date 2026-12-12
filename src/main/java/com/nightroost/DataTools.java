package com.nightroost;

import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import java.nio.file.*;
import java.sql.*;
import java.util.Collections;

/** Offline maintenance entrypoints. No HTTP server, no changes to source tables. */
class DataTools {
    private static final String ENTRIES =
            "id,platform,video_id,part,title,creator,category,duration,access,visibility,notes,tags,created_at,updated_at";
    private static final String OPENS = "day,source_key,viewer_key";

    static void run(String[] args) throws Exception {
        Path source =
                Path.of(System.getenv().getOrDefault("DATABASE_PATH", "data/night-roost.sqlite"))
                        .toRealPath();
        try (Connection from =
                DriverManager.getConnection("jdbc:sqlite:" + source.toUri() + "?mode=ro")) {
            if (args[0].equals("backup") && args.length == 2) {
                Path dest = Path.of(args[1]).toAbsolutePath();
                if (Files.exists(dest, LinkOption.NOFOLLOW_LINKS))
                    throw new FileAlreadyExistsException(dest.toString());
                try (var stmt = from.prepareStatement("VACUUM INTO ?")) {
                    stmt.setString(1, dest.toString());
                    stmt.execute();
                }
                System.out.println("SQLite backup created.");
            } else if (args[0].equals("import-mysql") && args.length == 1) {
                String url = System.getenv("MYSQL_URL");
                if (url == null || !url.startsWith("jdbc:mysql://"))
                    throw new IllegalArgumentException("Set MYSQL_URL");
                try (Connection to =
                        DriverManager.getConnection(
                                url,
                                System.getenv("MYSQL_USER"),
                                System.getenv("MYSQL_PASSWORD"))) {
                    ScriptUtils.executeSqlScript(to, new ClassPathResource("db/mysql.sql"));
                    transfer(from, to);
                }
            } else
                throw new IllegalArgumentException("Expected backup <new.sqlite> or import-mysql");
        }
    }

    static void transfer(Connection from, Connection to) throws SQLException {
        from.setAutoCommit(false);
        to.setAutoCommit(false);
        try {
            int entries = copy(from, to, "library_entries", ENTRIES);
            int opens = copy(from, to, "play_opens", OPENS);
            to.commit();
            System.out.printf("Copied %d entries and %d opens.%n", entries, opens);
        } catch (SQLException e) {
            to.rollback();
            throw e;
        } finally {
            from.rollback();
        }
    }

    private static int copy(Connection from, Connection to, String table, String columns)
            throws SQLException {
        try (var check = to.createStatement();
                var rows = check.executeQuery("SELECT 1 FROM " + table + " LIMIT 1")) {
            if (rows.next()) throw new SQLException("Destination must be empty: " + table);
        }
        int width = columns.split(",").length;
        String params = String.join(",", Collections.nCopies(width, "?"));
        try (var stmt = from.createStatement();
                var rows = stmt.executeQuery("SELECT " + columns + " FROM " + table);
                var insert =
                        to.prepareStatement(
                                "INSERT INTO "
                                        + table
                                        + " ("
                                        + columns
                                        + ") VALUES ("
                                        + params
                                        + ")")) {
            int count = 0;
            while (rows.next()) {
                for (int i = 1; i <= width; i++) insert.setObject(i, rows.getObject(i));
                insert.addBatch();
                if (++count % 500 == 0) insert.executeBatch();
            }
            if (count % 500 != 0) insert.executeBatch();
            return count;
        }
    }
}
