-- Phase C2: project, public and private channels, threads, and keeping history for people who
-- left. No new tables. Nothing is deleted when a person leaves or a team is deleted.

-- AlterTable
ALTER TABLE `chat_conversations`
    MODIFY `kind` ENUM('team', 'direct', 'project', 'public', 'private') NOT NULL,
    ADD COLUMN `project_id` CHAR(36) NULL,
    ADD COLUMN `name` VARCHAR(80) NULL,
    ADD COLUMN `channel_key` VARCHAR(80) NULL,
    ADD COLUMN `created_by_id` CHAR(36) NULL,
    ADD COLUMN `closed_at` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `chat_messages` ADD COLUMN `parent_id` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `chat_participants`
    ADD COLUMN `joined_at` DATETIME(3) NULL,
    ADD COLUMN `left_at` DATETIME(3) NULL,
    ADD COLUMN `left_seq` INTEGER NULL;

-- CreateIndex
CREATE UNIQUE INDEX `chat_conversations_organization_id_project_id_key` ON `chat_conversations`(`organization_id`, `project_id`);
CREATE UNIQUE INDEX `chat_conversations_organization_id_channel_key_key` ON `chat_conversations`(`organization_id`, `channel_key`);
CREATE INDEX `chat_conversations_created_by_id_idx` ON `chat_conversations`(`created_by_id`);
CREATE UNIQUE INDEX `chat_messages_organization_id_conversation_id_id_key` ON `chat_messages`(`organization_id`, `conversation_id`, `id`);
CREATE INDEX `chat_messages_organization_id_conversation_id_parent_id_seq_idx` ON `chat_messages`(`organization_id`, `conversation_id`, `parent_id`, `seq`);

-- AddForeignKey
ALTER TABLE `chat_conversations` ADD CONSTRAINT `chat_conversations_organization_id_project_id_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_conversations` ADD CONSTRAINT `chat_conversations_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_parent_fkey` FOREIGN KEY (`organization_id`, `conversation_id`, `parent_id`) REFERENCES `chat_messages`(`organization_id`, `conversation_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
