-- Phase 8A, part 1: comments, edit history, mentions, reactions and issue subscriptions.
-- Attachments follow in a later migration of the same phase.

-- CreateTable
CREATE TABLE `comments` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `parent_id` CHAR(36) NULL,
    `author_id` CHAR(36) NULL,
    `body` JSON NOT NULL,
    `body_text` TEXT NOT NULL,
    `edited_at` DATETIME(3) NULL,
    `edit_count` INTEGER NOT NULL DEFAULT 0,
    `deleted_at` DATETIME(3) NULL,
    `deleted_by_id` CHAR(36) NULL,
    `copied_from_key` VARCHAR(32) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `comments_organization_id_id_key`(`organization_id`, `id`),
    UNIQUE INDEX `comments_organization_id_issue_id_id_key`(`organization_id`, `issue_id`, `id`),
    INDEX `comments_organization_id_issue_id_parent_id_created_at_idx`(`organization_id`, `issue_id`, `parent_id`, `created_at`),
    INDEX `comments_author_id_idx`(`author_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `comment_edits` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `comment_id` CHAR(36) NOT NULL,
    `editor_id` CHAR(36) NULL,
    `body` JSON NOT NULL,
    `body_text` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `comment_edits_organization_id_comment_id_created_at_idx`(`organization_id`, `comment_id`, `created_at`),
    INDEX `comment_edits_editor_id_idx`(`editor_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mentions` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `comment_id` CHAR(36) NOT NULL,
    `mentioned_member_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `mentions_comment_id_mentioned_member_id_key`(`comment_id`, `mentioned_member_id`),
    INDEX `mentions_organization_id_mentioned_member_id_created_at_idx`(`organization_id`, `mentioned_member_id`, `created_at`),
    INDEX `mentions_organization_id_issue_id_idx`(`organization_id`, `issue_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reactions` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `comment_id` CHAR(36) NULL,
    `target_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    -- `emoji` VARCHAR(16) NOT NULL,
    `emoji` VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `reactions_target_id_member_id_emoji_key`(`target_id`, `member_id`, `emoji`),
    INDEX `reactions_organization_id_issue_id_idx`(`organization_id`, `issue_id`),
    INDEX `reactions_organization_id_comment_id_idx`(`organization_id`, `comment_id`),
    INDEX `reactions_member_id_idx`(`member_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue_subscriptions` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `reason` ENUM('manual', 'commenter', 'mentioned') NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `issue_subscriptions_issue_id_member_id_key`(`issue_id`, `member_id`),
    INDEX `issue_subscriptions_organization_id_member_id_idx`(`organization_id`, `member_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_organization_id_issue_id_parent_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`, `parent_id`) REFERENCES `comments`(`organization_id`, `issue_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_deleted_by_id_fkey` FOREIGN KEY (`deleted_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comment_edits` ADD CONSTRAINT `comment_edits_organization_id_comment_id_fkey` FOREIGN KEY (`organization_id`, `comment_id`) REFERENCES `comments`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comment_edits` ADD CONSTRAINT `comment_edits_editor_id_fkey` FOREIGN KEY (`editor_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mentions` ADD CONSTRAINT `mentions_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mentions` ADD CONSTRAINT `mentions_organization_id_comment_id_fkey` FOREIGN KEY (`organization_id`, `comment_id`) REFERENCES `comments`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mentions` ADD CONSTRAINT `mentions_mentioned_member_id_fkey` FOREIGN KEY (`mentioned_member_id`) REFERENCES `organization_members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reactions` ADD CONSTRAINT `reactions_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reactions` ADD CONSTRAINT `reactions_organization_id_comment_id_fkey` FOREIGN KEY (`organization_id`, `comment_id`) REFERENCES `comments`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reactions` ADD CONSTRAINT `reactions_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `organization_members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_subscriptions` ADD CONSTRAINT `issue_subscriptions_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_subscriptions` ADD CONSTRAINT `issue_subscriptions_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `organization_members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
