package com.nightroost;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.sql.*;
import java.util.*;

@Repository
class Library {
    private final JdbcTemplate db;
    private final ObjectMapper json;

    Library(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    private ObjectNode row(ResultSet rs, int number) throws SQLException {
        ObjectNode item = json.createObjectNode();
        for (String key :
                List.of(
                        "id",
                        "platform",
                        "title",
                        "creator",
                        "category",
                        "duration",
                        "access",
                        "visibility")) item.put(key, rs.getString(key));
        item.put("videoId", rs.getString("video_id"))
                .put("part", rs.getInt("part"))
                .put("createdAt", rs.getLong("created_at"))
                .put("updatedAt", rs.getLong("updated_at"));
        if (rs.getString("notes") != null) item.put("notes", rs.getString("notes"));
        try {
            item.set("tags", json.readTree(rs.getString("tags")));
        } catch (IOException ex) {
            throw new SQLException("Invalid tags", ex);
        }
        return item;
    }

    private String select(boolean admin) {
        String fields =
                "SELECT"
                    + " id,platform,video_id,part,title,creator,category,duration,access,visibility,tags,created_at,updated_at,";
        return fields
                + (admin
                        ? "notes FROM library_entries WHERE 1=1 "
                        : "NULL AS notes FROM library_entries WHERE visibility='public' ");
    }

    List<ObjectNode> list(boolean admin) {
        return db.query(select(admin) + "ORDER BY created_at DESC,id DESC", this::row);
    }

    ObjectNode get(String id, boolean admin) {
        return db.query(select(admin) + "AND id=?", this::row, id).stream()
                .findFirst()
                .orElseThrow(ApiError::missing);
    }

    @Transactional
    public ObjectNode add(Inputs.Source src, Inputs.Metadata m) {
        String id = UUID.randomUUID().toString();
        long now = System.currentTimeMillis();
        db.update(
                """
INSERT INTO library_entries(id,platform,video_id,part,title,creator,category,duration,access,visibility,notes,tags,created_at,updated_at)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
""",
                id,
                src.platform(),
                src.videoId(),
                src.part(),
                m.title(),
                m.creator(),
                m.category(),
                m.duration(),
                m.access(),
                m.visibility(),
                m.notes(),
                m.tags(),
                now,
                now);
        return get(id, true);
    }

    @Transactional
    public ObjectNode edit(String id, Inputs.Metadata m) {
        db.update(
                """
UPDATE library_entries SET title=?,creator=?,category=?,duration=?,access=?,visibility=?,notes=?,
    tags=COALESCE(?,tags),updated_at=? WHERE id=?
""",
                m.title(),
                m.creator(),
                m.category(),
                m.duration(),
                m.access(),
                m.visibility(),
                m.notes(),
                m.tags(),
                System.currentTimeMillis(),
                id);
        return get(id, true);
    }

    @Transactional
    public void remove(String id) {
        if (db.update("DELETE FROM library_entries WHERE id=?", id) == 0) throw ApiError.missing();
        db.update("DELETE FROM play_opens WHERE source_key=?", "entry:" + id);
    }
}
