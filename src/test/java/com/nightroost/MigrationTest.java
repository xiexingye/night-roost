package com.nightroost;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.sql.*;

class MigrationTest {
    @TempDir Path dir;

    @Test
    void v16DatabaseCanReopenAndPreserveRows() throws Exception {
        String url = "jdbc:sqlite:" + dir.resolve("v16.sqlite");
        try (Connection db = DriverManager.getConnection(url)) {
            Database.migrate(db);
            db.createStatement().execute("INSERT INTO play_opens VALUES (1,'test','viewer')");
        }
        try (Connection db = DriverManager.getConnection(url)) {
            Database.migrate(db);
            assertEquals(1, count(db, "play_opens"));
            assertEquals(2, count(db, "schema_migrations"));
        }
    }

    @Test
    void migrationErrorRollsBackEarlierSteps() throws Exception {
        try (Connection db = DriverManager.getConnection("jdbc:sqlite::memory:")) {
            db.createStatement().execute("CREATE TABLE play_opens (conflict INTEGER)");
            assertThrows(RuntimeException.class, () -> Database.migrate(db));
            assertEquals(0, count(db, "schema_migrations"));
            assertThrows(SQLException.class, () -> count(db, "library_entries"));
        }
    }

    @Test
    void copyFailureLeavesDestinationUntouched() throws Exception {
        try (Connection from = DriverManager.getConnection("jdbc:sqlite::memory:");
                Connection to = DriverManager.getConnection("jdbc:sqlite::memory:")) {
            Database.migrate(from);
            Database.migrate(to);
            from.createStatement()
                    .execute(
                            """
INSERT INTO library_entries (id,platform,video_id,title,created_at,updated_at)
VALUES ('id','youtube','abcdefghijk','雨声',1,1)
""");
            to.createStatement().execute("INSERT INTO play_opens VALUES (1,'test','viewer')");
            assertThrows(SQLException.class, () -> DataTools.transfer(from, to));
            assertEquals(0, count(to, "library_entries"));
            assertEquals(1, count(to, "play_opens"));
        }
    }

    private int count(Connection db, String table) throws SQLException {
        try (var stmt = db.createStatement();
                var rows = stmt.executeQuery("SELECT COUNT(*) FROM " + table)) {
            assertTrue(rows.next());
            return rows.getInt(1);
        }
    }
}
