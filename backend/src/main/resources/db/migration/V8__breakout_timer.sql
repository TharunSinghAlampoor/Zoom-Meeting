ALTER TABLE breakout_rooms
    ADD COLUMN closes_at TIMESTAMP NULL AFTER closed_at;
