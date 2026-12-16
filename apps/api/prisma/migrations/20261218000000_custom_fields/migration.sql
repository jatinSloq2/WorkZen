-- Phase 6, part 2: custom fields.

-- CreateTable
CREATE TABLE `custom_field_definitions` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `description` VARCHAR(200) NULL,
    `type` ENUM('text', 'number', 'date', 'single_select', 'multi_select', 'checkbox', 'person', 'link') NOT NULL,
    `scope` ENUM('organization', 'projects') NOT NULL DEFAULT 'organization',
    `required` BOOLEAN NOT NULL DEFAULT false,
    `position` INTEGER NOT NULL DEFAULT 0,
    `deleted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `custom_field_defs_org_deleted_position_idx`(`organization_id`, `deleted_at`, `position`),
    UNIQUE INDEX `custom_field_definitions_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `custom_field_options` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `field_id` CHAR(36) NOT NULL,
    `label` VARCHAR(60) NOT NULL,
    `position` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `custom_field_options_field_id_position_idx`(`field_id`, `position`),
    UNIQUE INDEX `custom_field_options_organization_id_id_key`(`organization_id`, `id`),
    UNIQUE INDEX `custom_field_options_field_id_label_key`(`field_id`, `label`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `custom_field_projects` (
    `organization_id` CHAR(36) NOT NULL,
    `field_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,

    INDEX `custom_field_projects_organization_id_project_id_idx`(`organization_id`, `project_id`),
    PRIMARY KEY (`field_id`, `project_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `custom_field_values` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `field_id` CHAR(36) NOT NULL,
    `text_value` TEXT NULL,
    `number_value` DECIMAL(18, 4) NULL,
    `date_value` DATE NULL,
    `bool_value` BOOLEAN NULL,
    `member_value_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `custom_field_values_organization_id_field_id_idx`(`organization_id`, `field_id`),
    INDEX `custom_field_values_member_value_id_idx`(`member_value_id`),
    UNIQUE INDEX `custom_field_values_issue_id_field_id_key`(`issue_id`, `field_id`),
    UNIQUE INDEX `custom_field_values_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `custom_field_value_options` (
    `organization_id` CHAR(36) NOT NULL,
    `value_id` CHAR(36) NOT NULL,
    `option_id` CHAR(36) NOT NULL,

    INDEX `custom_field_value_options_organization_id_option_id_idx`(`organization_id`, `option_id`),
    PRIMARY KEY (`value_id`, `option_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `custom_field_definitions` ADD CONSTRAINT `custom_field_definitions_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_options` ADD CONSTRAINT `custom_field_options_organization_id_field_id_fkey` FOREIGN KEY (`organization_id`, `field_id`) REFERENCES `custom_field_definitions`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_projects` ADD CONSTRAINT `custom_field_projects_organization_id_field_id_fkey` FOREIGN KEY (`organization_id`, `field_id`) REFERENCES `custom_field_definitions`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_projects` ADD CONSTRAINT `custom_field_projects_organization_id_project_id_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_values` ADD CONSTRAINT `custom_field_values_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_values` ADD CONSTRAINT `custom_field_values_organization_id_field_id_fkey` FOREIGN KEY (`organization_id`, `field_id`) REFERENCES `custom_field_definitions`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_values` ADD CONSTRAINT `custom_field_values_member_value_id_fkey` FOREIGN KEY (`member_value_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_value_options` ADD CONSTRAINT `custom_field_value_options_organization_id_value_id_fkey` FOREIGN KEY (`organization_id`, `value_id`) REFERENCES `custom_field_values`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_value_options` ADD CONSTRAINT `custom_field_value_options_organization_id_option_id_fkey` FOREIGN KEY (`organization_id`, `option_id`) REFERENCES `custom_field_options`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
