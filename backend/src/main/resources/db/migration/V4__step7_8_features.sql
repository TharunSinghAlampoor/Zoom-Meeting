ALTER TABLE chat_messages
    ADD COLUMN sender_participant_id BIGINT NULL AFTER sender_id;

ALTER TABLE chat_messages
    ADD COLUMN recipient_participant_id BIGINT NULL AFTER sender_participant_id;

ALTER TABLE recordings
    ADD COLUMN title VARCHAR(255) NULL AFTER recorded_by;

ALTER TABLE recordings
    ADD COLUMN egress_id VARCHAR(128) NULL AFTER file_url;

ALTER TABLE recordings
    ADD COLUMN storage_key VARCHAR(512) NULL AFTER egress_id;

ALTER TABLE recordings
    ADD COLUMN mime_type VARCHAR(100) NULL AFTER file_size_bytes;

ALTER TABLE recordings
    ADD COLUMN mode VARCHAR(24) NOT NULL DEFAULT 'LOCAL' AFTER status;

CREATE TABLE breakout_rooms (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    meeting_id BIGINT NOT NULL,
    room_index INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    status ENUM('CREATED', 'OPEN', 'CLOSED') NOT NULL DEFAULT 'CREATED',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_br_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    INDEX idx_br_meeting (meeting_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE breakout_assignments (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    breakout_room_id BIGINT NOT NULL,
    participant_id BIGINT NOT NULL,
    assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_ba_room FOREIGN KEY (breakout_room_id) REFERENCES breakout_rooms (id) ON DELETE CASCADE,
    CONSTRAINT fk_ba_participant FOREIGN KEY (participant_id) REFERENCES meeting_participants (id) ON DELETE CASCADE,
    CONSTRAINT uk_ba_participant UNIQUE (breakout_room_id, participant_id),
    INDEX idx_ba_participant (participant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE polls (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    meeting_id BIGINT NOT NULL,
    created_by_participant_id BIGINT NULL,
    question VARCHAR(500) NOT NULL,
    allow_multiple BOOLEAN NOT NULL DEFAULT FALSE,
    status ENUM('DRAFT', 'LIVE', 'ENDED') NOT NULL DEFAULT 'DRAFT',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMP NULL,
    CONSTRAINT fk_polls_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    INDEX idx_polls_meeting (meeting_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE poll_options (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    poll_id BIGINT NOT NULL,
    option_index INT NOT NULL,
    option_text VARCHAR(255) NOT NULL,
    CONSTRAINT fk_po_poll FOREIGN KEY (poll_id) REFERENCES polls (id) ON DELETE CASCADE,
    INDEX idx_po_poll (poll_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE poll_votes (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    poll_id BIGINT NOT NULL,
    option_id BIGINT NOT NULL,
    participant_id BIGINT NOT NULL,
    voted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_pv_poll FOREIGN KEY (poll_id) REFERENCES polls (id) ON DELETE CASCADE,
    CONSTRAINT fk_pv_option FOREIGN KEY (option_id) REFERENCES poll_options (id) ON DELETE CASCADE,
    CONSTRAINT fk_pv_participant FOREIGN KEY (participant_id) REFERENCES meeting_participants (id) ON DELETE CASCADE,
    CONSTRAINT uk_pv_vote UNIQUE (poll_id, option_id, participant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
