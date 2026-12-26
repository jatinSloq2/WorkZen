-- Phase C1: team chat and direct messages. A team chat has no member list of its own: who may
-- read it is read from `team_members` at the time of each request. `chat_participants` holds only
-- a person's read position and mute.

-- CreateTable
CREATE TABLE `chat_conversations` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `kind` ENUM('team', 'direct') NOT NULL,
    `team_id` CHAR(36) NULL,
    `member_a_id` CHAR(36) NULL,
    `member_b_id` CHAR(36) NULL,
    `direct_key` VARCHAR(73) NULL,
    `last_seq` INTEGER NOT NULL DEFAULT 0,
    `last_message_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `chat_conversations_organization_id_id_key`(`organization_id`, `id`),
    UNIQUE INDEX `chat_conversations_organization_id_team_id_key`(`organization_id`, `team_id`),
    UNIQUE INDEX `chat_conversations_organization_id_direct_key_key`(`organization_id`, `direct_key`),
    INDEX `chat_conversations_member_a_id_idx`(`member_a_id`),
    INDEX `chat_conversations_member_b_id_idx`(`member_b_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_messages` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `conversation_id` CHAR(36) NOT NULL,
    `seq` INTEGER NOT NULL,
    `author_id` CHAR(36) NULL,
    `body` JSON NOT NULL,
    `body_text` TEXT NOT NULL,
    `edited_at` DATETIME(3) NULL,
    `deleted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `chat_messages_conversation_id_seq_key`(`conversation_id`, `seq`),
    INDEX `chat_messages_organization_id_conversation_id_seq_idx`(`organization_id`, `conversation_id`, `seq`),
    INDEX `chat_messages_author_id_idx`(`author_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_participants` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `conversation_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `last_read_seq` INTEGER NOT NULL DEFAULT 0,
    `muted` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `chat_participants_conversation_id_member_id_key`(`conversation_id`, `member_id`),
    INDEX `chat_participants_organization_id_conversation_id_idx`(`organization_id`, `conversation_id`),
    INDEX `chat_participants_organization_id_member_id_idx`(`organization_id`, `member_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `chat_conversations` ADD CONSTRAINT `chat_conversations_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_conversations` ADD CONSTRAINT `chat_conversations_organization_id_team_id_fkey` FOREIGN KEY (`organization_id`, `team_id`) REFERENCES `teams`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_conversations` ADD CONSTRAINT `chat_conversations_member_a_id_fkey` FOREIGN KEY (`member_a_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_conversations` ADD CONSTRAINT `chat_conversations_member_b_id_fkey` FOREIGN KEY (`member_b_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_organization_id_conversation_id_fkey` FOREIGN KEY (`organization_id`, `conversation_id`) REFERENCES `chat_conversations`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_participants` ADD CONSTRAINT `chat_participants_organization_id_conversation_id_fkey` FOREIGN KEY (`organization_id`, `conversation_id`) REFERENCES `chat_conversations`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_participants` ADD CONSTRAINT `chat_participants_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- One chat for every team that already exists. Teams created later get theirs on first use.
INSERT INTO `chat_conversations` (`id`, `organization_id`, `kind`, `team_id`)
SELECT UUID(), `organization_id`, 'team', `id` FROM `teams`;
