package com.nightroost;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.List;

@Configuration
class Database {
    private final String url;

    Database(@Value("${roost.mysql}") String url) {
        this.url = url;
    }

    boolean mysql() {
        return !url.isBlank();
    }

    @Bean(destroyMethod = "close")
    HikariDataSource dataSource(
            @Value("${roost.path}") String file,
            @Value("${roost.user}") String user,
            @Value("${roost.secret}") String secret)
            throws Exception {
        var config = new HikariConfig();
        if (mysql()) {
            if (!url.startsWith("jdbc:mysql://"))
                throw new IllegalArgumentException("Invalid MYSQL_URL");
            config.setJdbcUrl(url);
            config.setUsername(user);
            config.setPassword(secret);
        } else {
            Path path = Path.of(file).toAbsolutePath();
            Files.createDirectories(path.getParent());
            config.setJdbcUrl("jdbc:sqlite:" + path);
            config.setMaximumPoolSize(1);
            config.addDataSourceProperty("busy_timeout", "5000");
        }
        var pool = new HikariDataSource(config);
        try (var conn = pool.getConnection()) {
            if (mysql()) ScriptUtils.executeSqlScript(conn, new ClassPathResource("db/mysql.sql"));
            else migrate(conn);
        } catch (Exception ex) {
            pool.close();
            throw ex;
        }
        return pool;
    }

    // Share v16's filename ledger and DDL so either runtime can reopen the same database.
    static void migrate(Connection conn) throws SQLException {
        try (var sql = conn.createStatement()) {
            sql.execute("PRAGMA journal_mode=WAL");
            sql.execute("CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY)");
            sql.execute("BEGIN IMMEDIATE");
            try (var check = conn.prepareStatement("SELECT 1 FROM schema_migrations WHERE name=?");
                    var record =
                            conn.prepareStatement(
                                    "INSERT INTO schema_migrations(name) VALUES(?)")) {
                for (String name : List.of("0000_early_randall.sql", "0001_rich_klaw.sql")) {
                    check.setString(1, name);
                    try (var found = check.executeQuery()) {
                        if (found.next()) continue;
                    }
                    ScriptUtils.executeSqlScript(conn, new ClassPathResource("db/" + name));
                    record.setString(1, name);
                    record.executeUpdate();
                }
                sql.execute("COMMIT");
            } catch (Exception failure) {
                sql.execute("ROLLBACK");
                throw failure;
            }
        }
    }
}
