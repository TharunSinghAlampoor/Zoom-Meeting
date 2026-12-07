ALTER TABLE meetings
    MODIFY COLUMN passcode VARCHAR(255) NULL,
    ADD COLUMN locked BOOLEAN NOT NULL DEFAULT FALSE AFTER waiting_room_enabled,
    ADD COLUMN duration_minutes INT NOT NULL DEFAULT 60 AFTER scheduled_at;

ALTER TABLE meeting_participants
    MODIFY COLUMN status ENUM('WAITING', 'JOINED', 'ADMITTED', 'LEFT', 'REMOVED') NOT NULL DEFAULT 'ADMITTED';

UPDATE meeting_participants
SET status = 'ADMITTED'
WHERE status = 'JOINED';

ALTER TABLE meeting_participants
    MODIFY COLUMN status ENUM('WAITING', 'ADMITTED', 'LEFT', 'REMOVED') NOT NULL DEFAULT 'ADMITTED';
