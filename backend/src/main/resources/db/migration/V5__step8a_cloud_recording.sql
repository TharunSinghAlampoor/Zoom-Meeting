-- Replace ENUM via temporary column so MySQL 8 and TiDB both execute cleanly.
ALTER TABLE recordings
    ADD COLUMN status_new ENUM('RECORDING', 'PROCESSING', 'READY', 'COMPLETED', 'FAILED') NOT NULL DEFAULT 'RECORDING' AFTER status;

UPDATE recordings
SET status_new = CASE status
    WHEN 'PROCESSING' THEN 'PROCESSING'
    WHEN 'READY' THEN 'READY'
    WHEN 'FAILED' THEN 'FAILED'
    ELSE 'RECORDING'
END;

ALTER TABLE recordings
    DROP FOREIGN KEY fk_rec_meeting;

DROP INDEX idx_rec_meeting_status ON recordings;

ALTER TABLE recordings
    DROP COLUMN status;

ALTER TABLE recordings
    RENAME COLUMN status_new TO status;

CREATE INDEX idx_rec_meeting_status ON recordings (meeting_id, status);

ALTER TABLE recordings
    ADD CONSTRAINT fk_rec_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE;

ALTER TABLE recordings
    ADD COLUMN error_message VARCHAR(1024) NULL AFTER mode;
