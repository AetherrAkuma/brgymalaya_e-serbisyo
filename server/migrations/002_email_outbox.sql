CREATE TABLE IF NOT EXISTS tbl_EmailOutbox (
    email_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    payload LONGTEXT NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    next_attempt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    INDEX idx_email_due (next_attempt, expires_at)
);
