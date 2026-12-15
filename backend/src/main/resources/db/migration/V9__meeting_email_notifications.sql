ALTER TABLE meetings
    ADD COLUMN reminder_sent_at TIMESTAMP NULL AFTER ended_at;

ALTER TABLE meetings
    ADD COLUMN recording_ready_sent_at TIMESTAMP NULL AFTER reminder_sent_at;

CREATE TABLE IF NOT EXISTS meeting_invites (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    meeting_id BIGINT NOT NULL,
    recipient_email VARCHAR(255) NOT NULL,
    status VARCHAR(20) NOT NULL,
    error_message VARCHAR(512) NULL,
    sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_mi_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    INDEX idx_mi_meeting (meeting_id),
    INDEX idx_mi_email (recipient_email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
