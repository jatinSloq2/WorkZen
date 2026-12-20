-- Phase 12A-3: recurring tasks. A rule creates real issues from an issue template on a schedule,
-- once per period. `recurring_runs` has one row per (rule, period key): its unique key is the
-- guard that makes a period run exactly once, even with two workers or after a restart.
-- Both tables keep organization_id. Foreign keys to tenant tables are composite
-- (organization_id, id). `created_by_id` and the run's `issue_id` are single-column keys with
-- ON DELETE SET NULL, like issue_templates.created_by_id: a composite key cannot be set to NULL
-- without nulling organization_id too. `assignee_id` and `reviewer_id` have NO foreign key on
-- purpose: members are removed by a hard delete, and SET NULL would make the rule forget that it
-- ever had an assignee, so it could not say why the issue was created unassigned. Both ids are
-- checked against the workspace's members every time they are saved and every time they are used.

-- CreateTable
CREATE TABLE `recurring_rules` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `template_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `kind` ENUM('daily', 'weekly', 'monthly_day', 'monthly_last_day', 'every_n_days') NOT NULL,
    `weekdays` INTEGER NOT NULL DEFAULT 0,
    `day_of_month` INTEGER NULL,
    `interval_days` INTEGER NULL,
    `time_of_day` CHAR(5) NOT NULL,
    `time_zone` VARCHAR(64) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NULL,
    `assignee_id` CHAR(36) NULL,
    `reviewer_id` CHAR(36) NULL,
    `created_by_id` CHAR(36) NULL,
    `paused` BOOLEAN NOT NULL DEFAULT false,
    `pause_reason` VARCHAR(255) NULL,
    `consecutive_failures` INTEGER NOT NULL DEFAULT 0,
    `last_run_at` DATETIME(3) NULL,
    `last_run_status` ENUM('created', 'skipped', 'failed') NULL,
    `next_due_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `recurring_rules_organization_id_id_key`(`organization_id`, `id`),
    INDEX `recurring_rules_deleted_at_paused_next_due_at_idx`(`deleted_at`, `paused`, `next_due_at`),
    INDEX `recurring_rules_organization_id_project_id_deleted_at_idx`(`organization_id`, `project_id`, `deleted_at`),
    INDEX `recurring_rules_organization_id_template_id_idx`(`organization_id`, `template_id`),
    INDEX `recurring_rules_assignee_id_idx`(`assignee_id`),
    INDEX `recurring_rules_reviewer_id_idx`(`reviewer_id`),
    INDEX `recurring_rules_created_by_id_idx`(`created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recurring_runs` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `rule_id` CHAR(36) NOT NULL,
    `period_key` VARCHAR(16) NOT NULL,
    `due_at` DATETIME(3) NOT NULL,
    `status` ENUM('created', 'skipped', 'failed') NOT NULL,
    `source` ENUM('schedule', 'manual') NOT NULL DEFAULT 'schedule',
    `issue_id` CHAR(36) NULL,
    `issue_key` VARCHAR(40) NULL,
    `reason` VARCHAR(500) NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finished_at` DATETIME(3) NULL,

    UNIQUE INDEX `recurring_runs_rule_id_period_key_key`(`rule_id`, `period_key`),
    INDEX `recurring_runs_organization_id_rule_id_started_at_idx`(`organization_id`, `rule_id`, `started_at`),
    INDEX `recurring_runs_issue_id_idx`(`issue_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `recurring_rules` ADD CONSTRAINT `recurring_rules_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_rules` ADD CONSTRAINT `recurring_rules_project_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_rules` ADD CONSTRAINT `recurring_rules_template_fkey` FOREIGN KEY (`organization_id`, `template_id`) REFERENCES `issue_templates`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_rules` ADD CONSTRAINT `recurring_rules_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_runs` ADD CONSTRAINT `recurring_runs_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_runs` ADD CONSTRAINT `recurring_runs_rule_fkey` FOREIGN KEY (`organization_id`, `rule_id`) REFERENCES `recurring_rules`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_runs` ADD CONSTRAINT `recurring_runs_issue_id_fkey` FOREIGN KEY (`issue_id`) REFERENCES `issues`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
