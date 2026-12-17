-- Phase 8A, part 5: attachments. The bytes live in private object storage; this table decides
-- who may see them.

-- CreateTable
CREATE TABLE `attachments` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `uploaded_by_id` CHAR(36) NULL,
    `filename` VARCHAR(255) NOT NULL,
    `content_type` VARCHAR(127) NOT NULL,
    `size` INTEGER NOT NULL,
    `storage_key` VARCHAR(255) NOT NULL,
    `copied_from_id` CHAR(36) NULL,
    `deleted_at` DATETIME(3) NULL,
    `deleted_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `attachments_organization_id_id_key`(`organization_id`, `id`),
    INDEX `attachments_organization_id_issue_id_created_at_idx`(`organization_id`, `issue_id`, `created_at`),
    INDEX `attachments_storage_key_idx`(`storage_key`),
    INDEX `attachments_uploaded_by_id_idx`(`uploaded_by_id`),
    INDEX `attachments_deleted_by_id_idx`(`deleted_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_uploaded_by_id_fkey` FOREIGN KEY (`uploaded_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_deleted_by_id_fkey` FOREIGN KEY (`deleted_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
