-- C3: one file on a chat message, and reactions.
ALTER TABLE `chat_messages`
    ADD COLUMN `file_name` VARCHAR(255) NULL,
    ADD COLUMN `file_type` VARCHAR(127) NULL,
    ADD COLUMN `file_size` INTEGER NULL,
    ADD COLUMN `storage_key` VARCHAR(255) NULL;

-- CreateTable
CREATE TABLE `chat_reactions` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `conversation_id` CHAR(36) NOT NULL,
    `message_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `emoji` VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `chat_reactions_message_id_member_id_emoji_key`(`message_id`, `member_id`, `emoji`),
    INDEX `chat_reactions_org_conversation_message_idx`(`organization_id`, `conversation_id`, `message_id`),
    INDEX `chat_reactions_member_id_idx`(`member_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `chat_reactions` ADD CONSTRAINT `chat_reactions_message_fkey` FOREIGN KEY (`organization_id`, `conversation_id`, `message_id`) REFERENCES `chat_messages`(`organization_id`, `conversation_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_reactions` ADD CONSTRAINT `chat_reactions_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `organization_members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
