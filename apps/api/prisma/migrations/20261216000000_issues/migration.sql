-- Phase 5: issue types, workflows and statuses, labels, issues, issue labels and issue links.

-- AlterTable
-- The last issue number handed out in each project. See Issue.number.
ALTER TABLE `projects` ADD COLUMN `issue_counter` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `issue_types` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `icon` VARCHAR(24) NOT NULL DEFAULT 'task',
    `position` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `issue_types_organization_id_name_key`(`organization_id`, `name`),
    UNIQUE INDEX `issue_types_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `workflows` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `workflows_organization_id_name_key`(`organization_id`, `name`),
    UNIQUE INDEX `workflows_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue_statuses` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `workflow_id` CHAR(36) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `category` ENUM('backlog', 'todo', 'in_progress', 'in_review', 'testing', 'done') NOT NULL,
    `position` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `issue_statuses_workflow_id_position_idx`(`workflow_id`, `position`),
    UNIQUE INDEX `issue_statuses_workflow_id_name_key`(`workflow_id`, `name`),
    UNIQUE INDEX `issue_statuses_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `labels` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `color` CHAR(7) NOT NULL DEFAULT '#94A3B8',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `labels_organization_id_name_key`(`organization_id`, `name`),
    UNIQUE INDEX `labels_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issues` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `issue_number` INTEGER NOT NULL,
    `type_id` CHAR(36) NOT NULL,
    `status_id` CHAR(36) NOT NULL,
    `parent_id` CHAR(36) NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `priority` ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
    `assignee_id` CHAR(36) NULL,
    `reviewer_id` CHAR(36) NULL,
    `reporter_id` CHAR(36) NULL,
    `start_date` DATE NULL,
    `due_date` DATE NULL,
    `estimate_hours` DECIMAL(6, 2) NULL,
    `deleted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `issues_organization_id_assignee_id_status_id_idx`(`organization_id`, `assignee_id`, `status_id`),
    INDEX `issues_organization_id_project_id_status_id_idx`(`organization_id`, `project_id`, `status_id`),
    INDEX `issues_organization_id_due_date_idx`(`organization_id`, `due_date`),
    INDEX `issues_parent_id_idx`(`parent_id`),
    INDEX `issues_reporter_id_idx`(`reporter_id`),
    INDEX `issues_reviewer_id_idx`(`reviewer_id`),
    UNIQUE INDEX `issues_project_id_issue_number_key`(`project_id`, `issue_number`),
    UNIQUE INDEX `issues_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue_labels` (
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `label_id` CHAR(36) NOT NULL,

    INDEX `issue_labels_organization_id_label_id_idx`(`organization_id`, `label_id`),
    PRIMARY KEY (`issue_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue_relationships` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `source_issue_id` CHAR(36) NOT NULL,
    `target_issue_id` CHAR(36) NOT NULL,
    `type` ENUM('blocks', 'relates') NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `issue_relationships_organization_id_target_issue_id_idx`(`organization_id`, `target_issue_id`),
    UNIQUE INDEX `issue_relationships_source_issue_id_target_issue_id_type_key`(`source_issue_id`, `target_issue_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `issue_types` ADD CONSTRAINT `issue_types_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `workflows` ADD CONSTRAINT `workflows_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_statuses` ADD CONSTRAINT `issue_statuses_organization_id_workflow_id_fkey` FOREIGN KEY (`organization_id`, `workflow_id`) REFERENCES `workflows`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `labels` ADD CONSTRAINT `labels_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issues` ADD CONSTRAINT `issues_organization_id_project_id_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issues` ADD CONSTRAINT `issues_organization_id_type_id_fkey` FOREIGN KEY (`organization_id`, `type_id`) REFERENCES `issue_types`(`organization_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issues` ADD CONSTRAINT `issues_organization_id_status_id_fkey` FOREIGN KEY (`organization_id`, `status_id`) REFERENCES `issue_statuses`(`organization_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issues` ADD CONSTRAINT `issues_organization_id_parent_id_fkey` FOREIGN KEY (`organization_id`, `parent_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issues` ADD CONSTRAINT `issues_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issues` ADD CONSTRAINT `issues_reviewer_id_fkey` FOREIGN KEY (`reviewer_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issues` ADD CONSTRAINT `issues_reporter_id_fkey` FOREIGN KEY (`reporter_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_labels` ADD CONSTRAINT `issue_labels_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_labels` ADD CONSTRAINT `issue_labels_organization_id_label_id_fkey` FOREIGN KEY (`organization_id`, `label_id`) REFERENCES `labels`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_relationships` ADD CONSTRAINT `issue_relationships_organization_id_source_issue_id_fkey` FOREIGN KEY (`organization_id`, `source_issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue_relationships` ADD CONSTRAINT `issue_relationships_organization_id_target_issue_id_fkey` FOREIGN KEY (`organization_id`, `target_issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: every workspace that already exists gets the default issue types and the default
-- workflow, the same ones a new workspace gets when it is created (see issues.defaults.ts).
INSERT INTO `issue_types` (`id`, `organization_id`, `name`, `icon`, `position`)
SELECT UUID(), o.`id`, t.`name`, t.`icon`, t.`position`
FROM `organizations` o
CROSS JOIN (
    SELECT 'Task' AS `name`, 'task' AS `icon`, 0 AS `position`
    UNION ALL SELECT 'Bug', 'bug', 1
    UNION ALL SELECT 'Feature', 'feature', 2
    UNION ALL SELECT 'Improvement', 'improvement', 3
) t;

INSERT INTO `workflows` (`id`, `organization_id`, `name`, `is_default`, `updated_at`)
SELECT UUID(), `id`, 'Default', true, CURRENT_TIMESTAMP(3) FROM `organizations`;

INSERT INTO `issue_statuses` (`id`, `organization_id`, `workflow_id`, `name`, `category`, `position`)
SELECT UUID(), w.`organization_id`, w.`id`, s.`name`, s.`category`, s.`position`
FROM `workflows` w
CROSS JOIN (
    SELECT 'Backlog' AS `name`, 'backlog' AS `category`, 0 AS `position`
    UNION ALL SELECT 'To Do', 'todo', 1
    UNION ALL SELECT 'In Progress', 'in_progress', 2
    UNION ALL SELECT 'In Review', 'in_review', 3
    UNION ALL SELECT 'Testing', 'testing', 4
    UNION ALL SELECT 'Done', 'done', 5
) s
WHERE w.`is_default` = true;
