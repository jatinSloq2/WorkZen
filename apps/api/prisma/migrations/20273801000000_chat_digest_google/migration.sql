-- C4: opt-in daily unread chat email. I6: Google sign-in.

CREATE TABLE `chat_digests` (
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `last_sent_on` CHAR(10) NULL,

    INDEX `chat_digests_member_id_idx`(`member_id`),
    PRIMARY KEY (`organization_id`, `member_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `external_identities` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `provider` VARCHAR(20) NOT NULL,
    `subject` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `linked_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `external_identities_provider_subject_key`(`provider`, `subject`),
    UNIQUE INDEX `external_identities_user_id_provider_key`(`user_id`, `provider`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `external_link_tokens` (
    `token_hash` CHAR(64) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `provider` VARCHAR(20) NOT NULL,
    `subject` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `external_link_tokens_user_id_idx`(`user_id`),
    PRIMARY KEY (`token_hash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `chat_digests` ADD CONSTRAINT `chat_digests_member_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `external_identities` ADD CONSTRAINT `external_identities_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `external_link_tokens` ADD CONSTRAINT `external_link_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
