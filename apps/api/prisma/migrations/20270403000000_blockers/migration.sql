-- Phase 9, part 3: blockers.

-- CreateTable
CREATE TABLE `blockers` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `reason` VARCHAR(1000) NOT NULL,
    `raised_by_id` CHAR(36) NULL,
    `raised_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `blocking_issue_id` CHAR(36) NULL,
    `resolved_by_id` CHAR(36) NULL,
    `resolved_at` DATETIME(3) NULL,
    `resolution_note` VARCHAR(1000) NULL,

    INDEX `blockers_organization_id_issue_id_resolved_at_idx`(`organization_id`, `issue_id`, `resolved_at`),
    INDEX `blockers_organization_id_resolved_at_raised_at_idx`(`organization_id`, `resolved_at`, `raised_at`),
    INDEX `blockers_raised_by_id_idx`(`raised_by_id`),
    INDEX `blockers_resolved_by_id_idx`(`resolved_by_id`),
    INDEX `blockers_blocking_issue_id_idx`(`blocking_issue_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `blockers` ADD CONSTRAINT `blockers_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `blockers` ADD CONSTRAINT `blockers_raised_by_id_fkey` FOREIGN KEY (`raised_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `blockers` ADD CONSTRAINT `blockers_resolved_by_id_fkey` FOREIGN KEY (`resolved_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `blockers` ADD CONSTRAINT `blockers_blocking_issue_id_fkey` FOREIGN KEY (`blocking_issue_id`) REFERENCES `issues`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
