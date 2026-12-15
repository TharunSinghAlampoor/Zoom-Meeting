ALTER TABLE breakout_rooms
    ADD COLUMN livekit_room_name VARCHAR(120) NULL AFTER name;

ALTER TABLE breakout_rooms
    ADD COLUMN closed_at TIMESTAMP NULL AFTER created_at;
