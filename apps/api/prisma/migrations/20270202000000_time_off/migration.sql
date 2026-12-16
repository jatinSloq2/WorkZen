-- Phase 10, part 2: time off entries.

-- CreateTable
CREATE TABLE `time_off_entries` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `half_day` BOOLEAN NOT NULL DEFAULT false,
    `type` ENUM('vacation', 'sick', 'personal', 'other') NOT NULL DEFAULT 'vacation',
    `status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    `reason` VARCHAR(280) NULL,
    `approver_id` CHAR(36) NULL,
    `decided_at` DATETIME(3) NULL,
    `decision_note` VARCHAR(280) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `time_off_entries_organization_id_member_id_start_date_idx`(`organization_id`, `member_id`, `start_date`),
    INDEX `time_off_entries_organization_id_status_start_date_idx`(`organization_id`, `status`, `start_date`),
    INDEX `time_off_entries_approver_id_idx`(`approver_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `time_off_entries` ADD CONSTRAINT `time_off_entries_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `time_off_entries` ADD CONSTRAINT `time_off_entries_approver_id_fkey` FOREIGN KEY (`approver_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
