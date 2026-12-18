-- Phase 9, part 4: work logs, their append-only history, and running timers.

-- CreateTable
CREATE TABLE `work_logs` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NULL,
    `work_date` DATE NOT NULL,
    `minutes` INTEGER NOT NULL,
    `note` VARCHAR(500) NULL,
    `source` ENUM('manual', 'timer') NOT NULL DEFAULT 'manual',
    `needs_review` BOOLEAN NOT NULL DEFAULT false,
    `deleted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `work_logs_organization_id_id_key`(`organization_id`, `id`),
    INDEX `work_logs_organization_id_issue_id_work_date_idx`(`organization_id`, `issue_id`, `work_date`),
    INDEX `work_logs_organization_id_member_id_work_date_idx`(`organization_id`, `member_id`, `work_date`),
    INDEX `work_logs_member_id_idx`(`member_id`),
    INDEX `work_logs_member_id_needs_review_idx`(`member_id`, `needs_review`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `work_log_edits` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `work_log_id` CHAR(36) NOT NULL,
    `editor_id` CHAR(36) NULL,
    `action` ENUM('edited', 'confirmed', 'deleted') NOT NULL,
    `previous_work_date` DATE NOT NULL,
    `previous_minutes` INTEGER NOT NULL,
    `previous_note` VARCHAR(500) NULL,
    `reason` VARCHAR(280) NULL,
    `correction` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `work_log_edits_organization_id_work_log_id_created_at_idx`(`organization_id`, `work_log_id`, `created_at`),
    INDEX `work_log_edits_editor_id_idx`(`editor_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `timers` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `timers_member_id_key`(`member_id`),
    INDEX `timers_organization_id_member_id_idx`(`organization_id`, `member_id`),
    INDEX `timers_organization_id_issue_id_idx`(`organization_id`, `issue_id`),
    INDEX `timers_started_at_idx`(`started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `work_logs` ADD CONSTRAINT `work_logs_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_logs` ADD CONSTRAINT `work_logs_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_log_edits` ADD CONSTRAINT `work_log_edits_organization_id_work_log_id_fkey` FOREIGN KEY (`organization_id`, `work_log_id`) REFERENCES `work_logs`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `work_log_edits` ADD CONSTRAINT `work_log_edits_editor_id_fkey` FOREIGN KEY (`editor_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `timers` ADD CONSTRAINT `timers_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `timers` ADD CONSTRAINT `timers_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
