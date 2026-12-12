CREATE DATABASE IF NOT EXISTS `Zoom`
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE `Zoom`;

CREATE TABLE IF NOT EXISTS users (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    avatar_url VARCHAR(512) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT uk_users_email UNIQUE (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meetings (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    meeting_code VARCHAR(32) NOT NULL,
    title VARCHAR(255) NOT NULL,
    host_id BIGINT NOT NULL,
    status ENUM('SCHEDULED', 'ACTIVE', 'ENDED') NOT NULL DEFAULT 'SCHEDULED',
    passcode VARCHAR(255) NULL,
    waiting_room_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    locked BOOLEAN NOT NULL DEFAULT FALSE,
    scheduled_at TIMESTAMP NULL,
    duration_minutes INT NOT NULL DEFAULT 60,
    started_at TIMESTAMP NULL,
    ended_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT uk_meetings_code UNIQUE (meeting_code),
    CONSTRAINT fk_meetings_host FOREIGN KEY (host_id) REFERENCES users (id) ON DELETE CASCADE,
    INDEX idx_meetings_meeting_code (meeting_code),
    INDEX idx_meetings_host_id (host_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meeting_participants (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    meeting_id BIGINT NOT NULL,
    user_id BIGINT NULL,
    display_name VARCHAR(100) NOT NULL,
    role ENUM('HOST', 'CO_HOST', 'PARTICIPANT') NOT NULL DEFAULT 'PARTICIPANT',
    status ENUM('WAITING', 'ADMITTED', 'LEFT', 'REMOVED') NOT NULL DEFAULT 'ADMITTED',
    joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    left_at TIMESTAMP NULL,
    CONSTRAINT fk_mp_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    CONSTRAINT fk_mp_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
    INDEX idx_mp_meeting_status (meeting_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chat_messages (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    meeting_id BIGINT NOT NULL,
    sender_id BIGINT NULL,
    sender_participant_id BIGINT NULL,
    recipient_participant_id BIGINT NULL,
    sender_name VARCHAR(100) NOT NULL,
    content TEXT NOT NULL,
    sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_chat_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    CONSTRAINT fk_chat_sender FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE SET NULL,
    INDEX idx_chat_meeting_sent_at (meeting_id, sent_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS recordings (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    meeting_id BIGINT NOT NULL,
    recorded_by BIGINT NULL,
    title VARCHAR(255) NULL,
    file_url VARCHAR(1024) NOT NULL,
    egress_id VARCHAR(128) NULL,
    storage_key VARCHAR(512) NULL,
    duration_seconds INT NULL,
    file_size_bytes BIGINT NULL,
    mime_type VARCHAR(100) NULL,
    status ENUM('RECORDING', 'PROCESSING', 'READY', 'COMPLETED', 'FAILED') NOT NULL DEFAULT 'RECORDING',
    mode VARCHAR(24) NOT NULL DEFAULT 'LOCAL',
    error_message VARCHAR(1024) NULL,
    started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMP NULL,
    CONSTRAINT fk_rec_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    CONSTRAINT fk_rec_user FOREIGN KEY (recorded_by) REFERENCES users (id) ON DELETE SET NULL,
    INDEX idx_rec_meeting_status (meeting_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_refresh_tokens_hash UNIQUE (token_hash),
    CONSTRAINT fk_rt_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    INDEX idx_rt_user_revoked (user_id, revoked)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS breakout_rooms (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    meeting_id BIGINT NOT NULL,
    room_index INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    livekit_room_name VARCHAR(120) NULL,
    status ENUM('CREATED', 'OPEN', 'CLOSED') NOT NULL DEFAULT 'CREATED',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP NULL,
    CONSTRAINT fk_br_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    INDEX idx_br_meeting (meeting_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS breakout_assignments (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    breakout_room_id BIGINT NOT NULL,
    participant_id BIGINT NOT NULL,
    assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_ba_room FOREIGN KEY (breakout_room_id) REFERENCES breakout_rooms (id) ON DELETE CASCADE,
    CONSTRAINT fk_ba_participant FOREIGN KEY (participant_id) REFERENCES meeting_participants (id) ON DELETE CASCADE,
    CONSTRAINT uk_ba_participant UNIQUE (breakout_room_id, participant_id),
    INDEX idx_ba_participant (participant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS polls (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    meeting_id BIGINT NOT NULL,
    created_by_participant_id BIGINT NULL,
    created_by BIGINT NULL,
    question VARCHAR(500) NOT NULL,
    type ENUM('SINGLE_CHOICE', 'MULTIPLE_CHOICE') NOT NULL DEFAULT 'SINGLE_CHOICE',
    allow_multiple BOOLEAN NOT NULL DEFAULT FALSE,
    status ENUM('DRAFT', 'LIVE', 'LAUNCHED', 'ENDED') NOT NULL DEFAULT 'DRAFT',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    launched_at TIMESTAMP NULL,
    ended_at TIMESTAMP NULL,
    CONSTRAINT fk_polls_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    CONSTRAINT fk_polls_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
    INDEX idx_polls_meeting (meeting_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS poll_options (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    poll_id BIGINT NOT NULL,
    option_index INT NOT NULL,
    option_text VARCHAR(255) NOT NULL,
    CONSTRAINT fk_po_poll FOREIGN KEY (poll_id) REFERENCES polls (id) ON DELETE CASCADE,
    INDEX idx_po_poll (poll_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS poll_votes (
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
