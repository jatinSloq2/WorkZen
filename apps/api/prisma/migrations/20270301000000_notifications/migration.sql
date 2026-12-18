-- Phase 8B, part 1: the inbox and the preferences.

-- CreateTable
CREATE TABLE `notifications` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(32) NOT NULL,
    `issue_id` CHAR(36) NULL,
    `project_id` CHAR(36) NULL,
    `actor_id` CHAR(36) NULL,
    `subject_member_id` CHAR(36) NULL,
    `data` JSON NULL,
    `dedupe_key` VARCHAR(96) NOT NULL,
    `in_app` BOOLEAN NOT NULL DEFAULT true,
    `by_email` BOOLEAN NOT NULL DEFAULT false,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `notifications_organization_id_id_key`(`organization_id`, `id`),
    UNIQUE INDEX `notifications_member_id_dedupe_key_key`(`member_id`, `dedupe_key`),
    INDEX `notifications_member_id_read_at_created_at_idx`(`member_id`, `read_at`, `created_at`),
    INDEX `notifications_organization_id_member_id_idx`(`organization_id`, `member_id`),
    INDEX `notifications_organization_id_issue_id_idx`(`organization_id`, `issue_id`),
    INDEX `notifications_organization_id_project_id_idx`(`organization_id`, `project_id`),
    INDEX `notifications_actor_id_idx`(`actor_id`),
    INDEX `notifications_subject_member_id_idx`(`subject_member_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_preferences` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `kinds` JSON NULL,
    `quiet_enabled` BOOLEAN NOT NULL DEFAULT false,
    `quiet_start` VARCHAR(5) NOT NULL DEFAULT '22:00',
    `quiet_end` VARCHAR(5) NOT NULL DEFAULT '07:00',
    `timezone` VARCHAR(64) NOT NULL DEFAULT 'UTC',
    `digest` ENUM('off', 'daily', 'weekly') NOT NULL DEFAULT 'off',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `notification_preferences_organization_id_member_id_key`(`organization_id`, `member_id`),
    INDEX `notification_preferences_digest_idx`(`digest`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_organization_id_project_id_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_subject_member_id_fkey` FOREIGN KEY (`subject_member_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_preferences` ADD CONSTRAINT `notification_preferences_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
