CREATE TABLE IF NOT EXISTS library_entries (
 id VARCHAR(36) PRIMARY KEY, platform VARCHAR(10) NOT NULL,
 video_id VARCHAR(12) NOT NULL, part INT NOT NULL DEFAULT 1,
 title VARCHAR(120) NOT NULL, creator VARCHAR(80) NOT NULL DEFAULT '',
 category VARCHAR(30) NOT NULL DEFAULT '未分类', tags JSON NOT NULL,
 duration VARCHAR(16) NOT NULL DEFAULT '', access VARCHAR(10) NOT NULL DEFAULT 'unknown',
 visibility VARCHAR(8) NOT NULL DEFAULT 'private', notes TEXT NOT NULL,
 created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
 UNIQUE KEY library_entries_source(platform,video_id,part),
 KEY library_entries_visibility_created(visibility,created_at),
 CHECK (platform IN ('bilibili','youtube') AND part>=1 AND (platform='bilibili' OR part=1)),
 CHECK (access IN ('unknown','free','preview','paid')),
 CHECK (visibility IN ('private','public'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
CREATE TABLE IF NOT EXISTS play_opens (
 day INT NOT NULL, source_key VARCHAR(50) NOT NULL, viewer_key CHAR(64) NOT NULL,
 PRIMARY KEY(day,source_key,viewer_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
