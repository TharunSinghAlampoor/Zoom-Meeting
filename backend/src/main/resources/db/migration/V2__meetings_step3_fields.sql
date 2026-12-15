ALTER TABLE meetings
    MODIFY COLUMN passcode VARCHAR(255) NULL;

ALTER TABLE meetings
    ADD COLUMN locked BOOLEAN NOT NULL DEFAULT FALSE AFTER waiting_room_enabled;

ALTER TABLE meetings
    ADD COLUMN duration_minutes INT NOT NULL DEFAULT 60 AFTER scheduled_at;

-- Replace ENUM via temporary column so MySQL 8 and TiDB both execute cleanly without mid-list ENUM MODIFY errors.
ALTER TABLE meeting_participants
    ADD COLUMN status_new ENUM('WAITING', 'ADMITTED', 'LEFT', 'REMOVED') NOT NULL DEFAULT 'ADMITTED' AFTER status;

UPDATE meeting_participants
SET status_new = CASE status
    WHEN 'WAITING' THEN 'WAITING'
    WHEN 'LEFT' THEN 'LEFT'
    WHEN 'REMOVED' THEN 'REMOVED'
    ELSE 'ADMITTED'
END;

ALTER TABLE meeting_participants
    DROP FOREIGN KEY fk_mp_meeting;

DROP INDEX idx_mp_meeting_status ON meeting_participants;

ALTER TABLE meeting_participants
    DROP COLUMN status;

ALTER TABLE meeting_participants
    RENAME COLUMN status_new TO status;

CREATE INDEX idx_mp_meeting_status ON meeting_participants (meeting_id, status);

ALTER TABLE meeting_participants
    ADD CONSTRAINT fk_mp_meeting FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE;
