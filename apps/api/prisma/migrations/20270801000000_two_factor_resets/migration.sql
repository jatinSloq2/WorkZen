-- Phase 13B: admin-started two-factor reset (delayed and cancellable).
-- The row belongs to the person (users, ON DELETE CASCADE) and records the workspace it came from.

-- CreateTable
CREATE TABLE `two_factor_resets` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `requested_by_id` CHAR(36) NULL,
    `token_hash` CHAR(64) NOT NULL,
    `effective_at` DATETIME(3) NOT NULL,
    `status` ENUM('pending', 'cancelled', 'applied') NOT NULL DEFAULT 'pending',
    `pending_user_id` CHAR(36) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `applied_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `two_factor_resets_token_hash_key`(`token_hash`),
    UNIQUE INDEX `two_factor_resets_pending_user_id_key`(`pending_user_id`),
    INDEX `two_factor_resets_user_id_status_idx`(`user_id`, `status`),
    INDEX `two_factor_resets_status_effective_at_idx`(`status`, `effective_at`),
    INDEX `two_factor_resets_organization_id_idx`(`organization_id`),
    INDEX `two_factor_resets_requested_by_id_idx`(`requested_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `two_factor_resets` ADD CONSTRAINT `two_factor_resets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `two_factor_resets` ADD CONSTRAINT `two_factor_resets_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `two_factor_resets` ADD CONSTRAINT `two_factor_resets_requested_by_id_fkey` FOREIGN KEY (`requested_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
