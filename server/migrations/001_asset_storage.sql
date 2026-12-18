CREATE TABLE IF NOT EXISTS tbl_StoredFiles (
    file_id VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    content LONGBLOB NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_stored_files_created_at (created_at)
);
