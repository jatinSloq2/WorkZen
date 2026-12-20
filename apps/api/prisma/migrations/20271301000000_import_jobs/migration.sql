-- Phase 12B-2a: CSV import, first half (upload, map, preview). A job is a draft: the file sits in
-- private object storage, the mapping and the last check sit here. Nothing is created from it.
-- `status` is a plain string so the next job (confirm and run) can add statuses without a migration.

-- CreateTable
CREATE TABLE `import_jobs` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'uploaded',
    `revision` INTEGER NOT NULL DEFAULT 1,
    `original_file_name` VARCHAR(255) NOT NULL,
    `storage_key` VARCHAR(255) NULL,
    `file_size` INTEGER NOT NULL,
    `delimiter` VARCHAR(12) NOT NULL,
    `row_count` INTEGER NOT NULL,
    `column_headers` JSON NOT NULL,
    `sample_rows` JSON NOT NULL,
    `file_problems` JSON NOT NULL,
    `mapping` JSON NULL,
    `options` JSON NULL,
    `preview_summary` JSON NULL,
    `preview_problems` JSON NULL,
    `previewed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `import_jobs_organization_id_id_key`(`organization_id`, `id`),
    INDEX `import_jobs_organization_id_project_id_status_idx`(`organization_id`, `project_id`, `status`),
    INDEX `import_jobs_status_expires_at_idx`(`status`, `expires_at`),
    INDEX `import_jobs_created_by_id_idx`(`created_by_id`),
    INDEX `import_jobs_storage_key_idx`(`storage_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `import_jobs` ADD CONSTRAINT `import_jobs_organization_id_project_id_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `import_jobs` ADD CONSTRAINT `import_jobs_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
