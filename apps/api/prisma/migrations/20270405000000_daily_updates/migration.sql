-- Phase 9, part 5: daily updates and the issues they link.

-- CreateTable
CREATE TABLE `daily_updates` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `update_date` DATE NOT NULL,
    `done` VARCHAR(2000) NULL,
    `next` VARCHAR(2000) NULL,
    `blocked` VARCHAR(2000) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `daily_updates_organization_id_id_key`(`organization_id`, `id`),
    UNIQUE INDEX `daily_updates_organization_id_member_id_update_date_key`(`organization_id`, `member_id`, `update_date`),
    INDEX `daily_updates_organization_id_update_date_idx`(`organization_id`, `update_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `daily_update_issues` (
    `organization_id` CHAR(36) NOT NULL,
    `daily_update_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,

    INDEX `daily_update_issues_organization_id_daily_update_id_idx`(`organization_id`, `daily_update_id`),
    INDEX `daily_update_issues_organization_id_issue_id_idx`(`organization_id`, `issue_id`),
    PRIMARY KEY (`daily_update_id`, `issue_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `daily_updates` ADD CONSTRAINT `daily_updates_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `daily_update_issues` ADD CONSTRAINT `daily_update_issues_organization_id_daily_update_id_fkey` FOREIGN KEY (`organization_id`, `daily_update_id`) REFERENCES `daily_updates`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `daily_update_issues` ADD CONSTRAINT `daily_update_issues_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
