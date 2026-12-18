-- Phase 8B, part 3: digest runs, and the link from a notification to the digest that carried it.

-- CreateTable
CREATE TABLE `notification_digest_runs` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `frequency` ENUM('daily', 'weekly') NOT NULL,
    `period_key` VARCHAR(16) NOT NULL,
    `status` ENUM('pending', 'sending', 'sent', 'dead', 'skipped') NOT NULL DEFAULT 'pending',
    `item_count` INTEGER NOT NULL DEFAULT 0,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(255) NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `notification_digest_runs_member_id_frequency_period_key_key`(`member_id`, `frequency`, `period_key`),
    INDEX `notification_digest_runs_organization_id_member_id_idx`(`organization_id`, `member_id`),
    INDEX `notification_digest_runs_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable
ALTER TABLE `notifications` ADD COLUMN `digest_run_id` CHAR(36) NULL;

-- CreateIndex
CREATE INDEX `notifications_digest_run_id_idx` ON `notifications`(`digest_run_id`);

-- AddForeignKey
ALTER TABLE `notification_digest_runs` ADD CONSTRAINT `notification_digest_runs_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_digest_run_id_fkey` FOREIGN KEY (`digest_run_id`) REFERENCES `notification_digest_runs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
