-- Phase 12B-3: owner data export (one ZIP of the workspace's own data, built by the worker).
-- `active_organization_id` is the database rule behind "one export at a time": it holds the
-- organization id while an export is queued or running and is NULL otherwise, and a unique key on
-- it lets only one such row exist per organization (MySQL allows many NULLs under a unique key).

-- CreateTable
CREATE TABLE `data_exports` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `requested_by_id` CHAR(36) NULL,
    `status` ENUM('queued', 'running', 'done', 'failed', 'expired') NOT NULL DEFAULT 'queued',
    `active_organization_id` CHAR(36) NULL,
    `storage_key` VARCHAR(255) NULL,
    `size_bytes` BIGINT NULL,
    `started_at` DATETIME(3) NULL,
    `finished_at` DATETIME(3) NULL,
    `expires_at` DATETIME(3) NULL,
    `error` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `data_exports_active_organization_id_key`(`active_organization_id`),
    UNIQUE INDEX `data_exports_organization_id_id_key`(`organization_id`, `id`),
    INDEX `data_exports_organization_id_created_at_idx`(`organization_id`, `created_at`),
    INDEX `data_exports_status_created_at_idx`(`status`, `created_at`),
    INDEX `data_exports_status_expires_at_idx`(`status`, `expires_at`),
    INDEX `data_exports_requested_by_id_idx`(`requested_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `data_exports` ADD CONSTRAINT `data_exports_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `data_exports` ADD CONSTRAINT `data_exports_requested_by_id_fkey` FOREIGN KEY (`requested_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
