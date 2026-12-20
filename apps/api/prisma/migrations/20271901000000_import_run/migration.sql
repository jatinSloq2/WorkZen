-- Phase 12B-2b: CSV import, second half (confirm, run, resume, report).
-- `import_jobs.status` is a plain string: this phase adds queued, running, completed,
-- completed_with_errors, failed and canceled without touching the column.
-- `import_rows` holds one row per file row once a job runs. Its state is written in the same
-- transaction as the issue, so a row that has an issue id is never created twice.

-- AlterTable
ALTER TABLE `import_jobs`
    ADD COLUMN `confirmed_at` DATETIME(3) NULL,
    ADD COLUMN `confirmed_revision` INTEGER NULL,
    ADD COLUMN `confirmed_by_id` CHAR(36) NULL,
    ADD COLUMN `started_at` DATETIME(3) NULL,
    ADD COLUMN `finished_at` DATETIME(3) NULL,
    ADD COLUMN `heartbeat_at` DATETIME(3) NULL,
    ADD COLUMN `claim_token` CHAR(36) NULL,
    ADD COLUMN `cancel_requested_at` DATETIME(3) NULL,
    ADD COLUMN `failure_reason` VARCHAR(500) NULL,
    ADD COLUMN `processed_count` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `created_count` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `skipped_count` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `failed_count` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `warned_count` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `report_storage_key` VARCHAR(255) NULL,
    ADD COLUMN `report_row_count` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `purged_at` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `import_jobs_status_heartbeat_at_idx` ON `import_jobs`(`status`, `heartbeat_at`);

-- CreateIndex
CREATE INDEX `import_jobs_status_finished_at_idx` ON `import_jobs`(`status`, `finished_at`);

-- CreateIndex
CREATE INDEX `import_jobs_confirmed_by_id_idx` ON `import_jobs`(`confirmed_by_id`);

-- AddForeignKey
ALTER TABLE `import_jobs` ADD CONSTRAINT `import_jobs_confirmed_by_id_fkey` FOREIGN KEY (`confirmed_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE `import_rows` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `job_id` CHAR(36) NOT NULL,
    `row_number` INTEGER NOT NULL,
    `state` VARCHAR(12) NOT NULL DEFAULT 'pending',
    `issue_id` CHAR(36) NULL,
    `warned` BOOLEAN NOT NULL DEFAULT false,
    `warnings` JSON NULL,
    `error_text` VARCHAR(1000) NULL,
    `walk_remaining` JSON NULL,
    `processed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `import_rows_job_id_row_number_key`(`job_id`, `row_number`),
    INDEX `import_rows_job_id_state_idx`(`job_id`, `state`),
    INDEX `import_rows_organization_id_job_id_idx`(`organization_id`, `job_id`),
    INDEX `import_rows_issue_id_idx`(`issue_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `import_rows` ADD CONSTRAINT `import_rows_organization_id_job_id_fkey` FOREIGN KEY (`organization_id`, `job_id`) REFERENCES `import_jobs`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
