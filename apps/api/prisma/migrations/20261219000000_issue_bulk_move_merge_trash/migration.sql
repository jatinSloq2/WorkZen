-- Phase 6, parts 3-5: trash (deleted_by), merge (merged_into_id) and moved-issue key aliases.

-- AlterTable
ALTER TABLE `issues`
    ADD COLUMN `deleted_by_id` CHAR(36) NULL,
    ADD COLUMN `merged_into_id` CHAR(36) NULL,
    ADD COLUMN `merged_at` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `issues_organization_id_deleted_at_idx` ON `issues`(`organization_id`, `deleted_at`);

-- CreateIndex
CREATE INDEX `issues_organization_id_merged_into_id_idx` ON `issues`(`organization_id`, `merged_into_id`);

-- CreateTable
CREATE TABLE `issue_key_aliases` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `project_key` VARCHAR(10) NOT NULL,
    `issue_number` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `issue_key_aliases_organization_id_issue_id_idx`(`organization_id`, `issue_id`),
    UNIQUE INDEX `issue_key_aliases_organization_id_project_key_issue_number_key`(`organization_id`, `project_key`, `issue_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `issues` ADD CONSTRAINT `issues_deleted_by_id_fkey` FOREIGN KEY (`deleted_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issues` ADD CONSTRAINT `issues_organization_id_merged_into_id_fkey` FOREIGN KEY (`organization_id`, `merged_into_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_key_aliases` ADD CONSTRAINT `issue_key_aliases_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
