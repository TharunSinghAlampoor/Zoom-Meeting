ALTER TABLE polls
    ADD COLUMN created_by BIGINT NULL AFTER created_by_participant_id;

ALTER TABLE polls
    ADD COLUMN type ENUM('SINGLE_CHOICE', 'MULTIPLE_CHOICE') NOT NULL DEFAULT 'SINGLE_CHOICE' AFTER question;

-- Replace ENUM via temporary column and add foreign key separately for TiDB compatibility.
ALTER TABLE polls
    ADD COLUMN status_new ENUM('DRAFT', 'LIVE', 'LAUNCHED', 'ENDED') NOT NULL DEFAULT 'DRAFT' AFTER status;

ALTER TABLE polls
    ADD COLUMN launched_at TIMESTAMP NULL AFTER created_at;

UPDATE polls
SET status_new = CASE status
    WHEN 'LIVE' THEN 'LIVE'
    WHEN 'ENDED' THEN 'ENDED'
    ELSE 'DRAFT'
END;

ALTER TABLE polls
    DROP COLUMN status;

ALTER TABLE polls
    RENAME COLUMN status_new TO status;

CREATE INDEX idx_polls_created_by ON polls (created_by);

ALTER TABLE polls
    ADD CONSTRAINT fk_polls_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL;

UPDATE polls
SET type = CASE WHEN allow_multiple = TRUE THEN 'MULTIPLE_CHOICE' ELSE 'SINGLE_CHOICE' END;

UPDATE polls
SET launched_at = created_at
WHERE status IN ('LIVE', 'LAUNCHED') AND launched_at IS NULL;
