ALTER TABLE polls
    ADD COLUMN created_by BIGINT NULL AFTER created_by_participant_id,
    ADD COLUMN type ENUM('SINGLE_CHOICE', 'MULTIPLE_CHOICE') NOT NULL DEFAULT 'SINGLE_CHOICE' AFTER question,
    MODIFY COLUMN status ENUM('DRAFT', 'LIVE', 'LAUNCHED', 'ENDED') NOT NULL DEFAULT 'DRAFT',
    ADD COLUMN launched_at TIMESTAMP NULL AFTER created_at,
    ADD CONSTRAINT fk_polls_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL;

UPDATE polls
SET type = CASE WHEN allow_multiple = TRUE THEN 'MULTIPLE_CHOICE' ELSE 'SINGLE_CHOICE' END;

UPDATE polls
SET launched_at = created_at
WHERE status IN ('LIVE', 'LAUNCHED') AND launched_at IS NULL;
