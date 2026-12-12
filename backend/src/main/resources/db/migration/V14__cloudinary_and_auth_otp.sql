ALTER TABLE recordings
    ADD COLUMN public_id VARCHAR(512) NULL AFTER storage_key;

ALTER TABLE users
    ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN otp_code VARCHAR(12) NULL,
    ADD COLUMN otp_purpose VARCHAR(24) NULL,
    ADD COLUMN otp_expires_at TIMESTAMP NULL;
