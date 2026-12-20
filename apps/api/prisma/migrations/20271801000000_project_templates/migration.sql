-- Phase 12A-2: project templates. A template holds the settings, milestones (as day offsets from the
-- project start), linked custom fields and starter issue templates of a kind of project.
-- Every table keeps organization_id, and every foreign key to a tenant table is composite
-- (organization_id, id), so a row can never reference another workspace's data.
--
-- Names are unique per organization among live templates. A soft-deleted template sets live_slot to
-- NULL, and a unique index treats NULLs as different, so the database (not only the code) refuses a
-- second live template with the same name and still lets a deleted name be used again.

-- CreateTable
CREATE TABLE `project_templates` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `description` VARCHAR(500) NULL,
    `visibility` ENUM('public', 'private') NOT NULL DEFAULT 'public',
    `review_required` BOOLEAN NOT NULL DEFAULT true,
    `testing_required` BOOLEAN NOT NULL DEFAULT true,
    `live_slot` TINYINT NULL DEFAULT 1,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `project_templates_organization_id_id_key`(`organization_id`, `id`),
    UNIQUE INDEX `project_templates_org_name_live_key`(`organization_id`, `name`, `live_slot`),
    INDEX `project_templates_org_deleted_name_idx`(`organization_id`, `deleted_at`, `name`),
    INDEX `project_templates_created_by_id_idx`(`created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_template_milestones` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `template_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `description` VARCHAR(280) NULL,
    `due_offset_days` INTEGER NULL,
    `position` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `project_template_milestones_template_idx`(`organization_id`, `template_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_template_fields` (
    `organization_id` CHAR(36) NOT NULL,
    `template_id` CHAR(36) NOT NULL,
    `field_id` CHAR(36) NOT NULL,

    INDEX `project_template_fields_organization_id_template_id_idx`(`organization_id`, `template_id`),
    INDEX `project_template_fields_organization_id_field_id_idx`(`organization_id`, `field_id`),
    PRIMARY KEY (`template_id`, `field_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_template_issue_templates` (
    `organization_id` CHAR(36) NOT NULL,
    `template_id` CHAR(36) NOT NULL,
    `issue_template_id` CHAR(36) NOT NULL,
    `position` INTEGER NOT NULL,

    INDEX `project_template_issue_templates_template_idx`(`organization_id`, `template_id`, `position`),
    INDEX `project_template_issue_templates_issue_template_idx`(`organization_id`, `issue_template_id`),
    PRIMARY KEY (`template_id`, `issue_template_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `project_templates` ADD CONSTRAINT `project_templates_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `project_templates` ADD CONSTRAINT `project_templates_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `project_template_milestones` ADD CONSTRAINT `project_template_milestones_template_fkey` FOREIGN KEY (`organization_id`, `template_id`) REFERENCES `project_templates`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `project_template_fields` ADD CONSTRAINT `project_template_fields_template_fkey` FOREIGN KEY (`organization_id`, `template_id`) REFERENCES `project_templates`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `project_template_fields` ADD CONSTRAINT `project_template_fields_field_fkey` FOREIGN KEY (`organization_id`, `field_id`) REFERENCES `custom_field_definitions`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `project_template_issue_templates` ADD CONSTRAINT `project_template_issue_templates_template_fkey` FOREIGN KEY (`organization_id`, `template_id`) REFERENCES `project_templates`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `project_template_issue_templates` ADD CONSTRAINT `project_template_issue_templates_issue_template_fkey` FOREIGN KEY (`organization_id`, `issue_template_id`) REFERENCES `issue_templates`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
