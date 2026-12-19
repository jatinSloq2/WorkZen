-- Phase 12A-1: issue templates, their subtask items, and the projects and labels they point at.
-- Every table keeps organization_id, and every foreign key to a tenant table is composite
-- (organization_id, id), so a row can never reference another workspace's data.

-- CreateTable
CREATE TABLE `issue_templates` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `scope` ENUM('organization', 'projects') NOT NULL DEFAULT 'organization',
    `title_pattern` VARCHAR(200) NOT NULL,
    `description` JSON NULL,
    `type_id` CHAR(36) NULL,
    `priority` ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
    `estimate_hours` DECIMAL(6, 2) NULL,
    `due_in_days` INTEGER NULL,
    `custom_values` JSON NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `issue_templates_organization_id_id_key`(`organization_id`, `id`),
    INDEX `issue_templates_org_deleted_name_idx`(`organization_id`, `deleted_at`, `name`),
    INDEX `issue_templates_organization_id_type_id_idx`(`organization_id`, `type_id`),
    INDEX `issue_templates_created_by_id_idx`(`created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue_template_projects` (
    `organization_id` CHAR(36) NOT NULL,
    `template_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,

    INDEX `issue_template_projects_organization_id_template_id_idx`(`organization_id`, `template_id`),
    INDEX `issue_template_projects_organization_id_project_id_idx`(`organization_id`, `project_id`),
    PRIMARY KEY (`template_id`, `project_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue_template_labels` (
    `organization_id` CHAR(36) NOT NULL,
    `template_id` CHAR(36) NOT NULL,
    `label_id` CHAR(36) NOT NULL,

    INDEX `issue_template_labels_organization_id_template_id_idx`(`organization_id`, `template_id`),
    INDEX `issue_template_labels_organization_id_label_id_idx`(`organization_id`, `label_id`),
    PRIMARY KEY (`template_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue_template_items` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `template_id` CHAR(36) NOT NULL,
    `parent_id` CHAR(36) NULL,
    `position` INTEGER NOT NULL,
    `title_pattern` VARCHAR(200) NOT NULL,
    `description` JSON NULL,
    `type_id` CHAR(36) NULL,
    `priority` ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
    `estimate_hours` DECIMAL(6, 2) NULL,
    `due_in_days` INTEGER NULL,
    `custom_values` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `issue_template_items_organization_id_id_key`(`organization_id`, `id`),
    UNIQUE INDEX `issue_template_items_organization_id_template_id_id_key`(`organization_id`, `template_id`, `id`),
    INDEX `issue_template_items_parent_idx`(`organization_id`, `template_id`, `parent_id`),
    INDEX `issue_template_items_organization_id_type_id_idx`(`organization_id`, `type_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue_template_item_labels` (
    `organization_id` CHAR(36) NOT NULL,
    `item_id` CHAR(36) NOT NULL,
    `label_id` CHAR(36) NOT NULL,

    INDEX `issue_template_item_labels_organization_id_item_id_idx`(`organization_id`, `item_id`),
    INDEX `issue_template_item_labels_organization_id_label_id_idx`(`organization_id`, `label_id`),
    PRIMARY KEY (`item_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `issue_templates` ADD CONSTRAINT `issue_templates_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_templates` ADD CONSTRAINT `issue_templates_type_fkey` FOREIGN KEY (`organization_id`, `type_id`) REFERENCES `issue_types`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_templates` ADD CONSTRAINT `issue_templates_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_template_projects` ADD CONSTRAINT `issue_template_projects_template_fkey` FOREIGN KEY (`organization_id`, `template_id`) REFERENCES `issue_templates`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_template_projects` ADD CONSTRAINT `issue_template_projects_project_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_template_labels` ADD CONSTRAINT `issue_template_labels_template_fkey` FOREIGN KEY (`organization_id`, `template_id`) REFERENCES `issue_templates`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_template_labels` ADD CONSTRAINT `issue_template_labels_label_fkey` FOREIGN KEY (`organization_id`, `label_id`) REFERENCES `labels`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_template_items` ADD CONSTRAINT `issue_template_items_template_fkey` FOREIGN KEY (`organization_id`, `template_id`) REFERENCES `issue_templates`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_template_items` ADD CONSTRAINT `issue_template_items_parent_fkey` FOREIGN KEY (`organization_id`, `template_id`, `parent_id`) REFERENCES `issue_template_items`(`organization_id`, `template_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_template_items` ADD CONSTRAINT `issue_template_items_type_fkey` FOREIGN KEY (`organization_id`, `type_id`) REFERENCES `issue_types`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_template_item_labels` ADD CONSTRAINT `issue_template_item_labels_item_fkey` FOREIGN KEY (`organization_id`, `item_id`) REFERENCES `issue_template_items`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_template_item_labels` ADD CONSTRAINT `issue_template_item_labels_label_fkey` FOREIGN KEY (`organization_id`, `label_id`) REFERENCES `labels`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
