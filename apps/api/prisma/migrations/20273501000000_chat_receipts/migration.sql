-- Delivered and read status, and last seen.
ALTER TABLE `chat_participants` ADD COLUMN `delivered_seq` INTEGER NOT NULL DEFAULT 0;

-- What was read had been delivered.
UPDATE `chat_participants` SET `delivered_seq` = `last_read_seq`;

ALTER TABLE `users`
    ADD COLUMN `last_seen_at` DATETIME(3) NULL,
    ADD COLUMN `online` BOOLEAN NOT NULL DEFAULT false;
