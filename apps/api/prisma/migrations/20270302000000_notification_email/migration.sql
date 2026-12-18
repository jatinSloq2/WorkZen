-- Phase 8B, part 2: email deliveries and unsubscribe links.

-- CreateTable
CREATE TABLE `notification_deliveries` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `notification_id` CHAR(36) NOT NULL,
    `status` ENUM('pending', 'sending', 'sent', 'dead', 'skipped') NOT NULL DEFAULT 'pending',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(255) NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `notification_deliveries_notification_id_key`(`notification_id`),
    INDEX `notification_deliveries_organization_id_notification_id_idx`(`organization_id`, `notification_id`),
    INDEX `notification_deliveries_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_unsubscribe_tokens` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `target` VARCHAR(32) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `notification_unsubscribe_tokens_token_hash_key`(`token_hash`),
    INDEX `notification_unsubscribe_tokens_organization_id_member_id_idx`(`organization_id`, `member_id`),
    INDEX `notification_unsubscribe_tokens_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `notification_deliveries` ADD CONSTRAINT `notification_deliveries_organization_id_notification_id_fkey` FOREIGN KEY (`organization_id`, `notification_id`) REFERENCES `notifications`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_unsubscribe_tokens` ADD CONSTRAINT `notification_unsubscribe_tokens_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
