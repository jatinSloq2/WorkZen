-- Phase 7: workflow rules, status history, the approval record and the notification outbox.

-- AlterTable
-- A project can turn review or testing off. Both are on by default, as in the default workflow.
ALTER TABLE `projects`
    ADD COLUMN `review_required` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `testing_required` BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE `workflow_transitions` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `workflow_id` CHAR(36) NOT NULL,
    `from_status_id` CHAR(36) NOT NULL,
    `to_status_id` CHAR(36) NOT NULL,
    `requires_reason` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `workflow_transitions_organization_id_workflow_id_idx`(`organization_id`, `workflow_id`),
    UNIQUE INDEX `workflow_transitions_workflow_id_from_status_id_to_status_id_key`(`workflow_id`, `from_status_id`, `to_status_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue_status_history` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `from_status_id` CHAR(36) NULL,
    `to_status_id` CHAR(36) NOT NULL,
    `actor_id` CHAR(36) NULL,
    `reason` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `issue_status_history_organization_id_issue_id_created_at_idx`(`organization_id`, `issue_id`, `created_at`),
    INDEX `issue_status_history_organization_id_to_status_id_created_at_idx`(`organization_id`, `to_status_id`, `created_at`),
    INDEX `issue_status_history_actor_id_idx`(`actor_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
-- The approval record. Phase 9 adds the screens that write it; Phase 7 only reads it.
CREATE TABLE `reviews` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `decision` ENUM('approved', 'changes_requested') NOT NULL,
    `decided_by_id` CHAR(36) NULL,
    `comment` VARCHAR(1000) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `reviews_organization_id_issue_id_created_at_idx`(`organization_id`, `issue_id`, `created_at`),
    INDEX `reviews_decided_by_id_idx`(`decided_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
-- Written in the same transaction as the change it announces. A relay sends it to the queue.
CREATE TABLE `outbox_events` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `type` VARCHAR(48) NOT NULL,
    `payload` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processed_at` DATETIME(3) NULL,

    INDEX `outbox_events_processed_at_created_at_idx`(`processed_at`, `created_at`),
    INDEX `outbox_events_organization_id_created_at_idx`(`organization_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `workflow_transitions` ADD CONSTRAINT `workflow_transitions_organization_id_workflow_id_fkey` FOREIGN KEY (`organization_id`, `workflow_id`) REFERENCES `workflows`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `workflow_transitions` ADD CONSTRAINT `workflow_transitions_organization_id_from_status_id_fkey` FOREIGN KEY (`organization_id`, `from_status_id`) REFERENCES `issue_statuses`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `workflow_transitions` ADD CONSTRAINT `workflow_transitions_organization_id_to_status_id_fkey` FOREIGN KEY (`organization_id`, `to_status_id`) REFERENCES `issue_statuses`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `issue_status_history` ADD CONSTRAINT `issue_status_history_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `issue_status_history` ADD CONSTRAINT `issue_status_history_organization_id_from_status_id_fkey` FOREIGN KEY (`organization_id`, `from_status_id`) REFERENCES `issue_statuses`(`organization_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `issue_status_history` ADD CONSTRAINT `issue_status_history_organization_id_to_status_id_fkey` FOREIGN KEY (`organization_id`, `to_status_id`) REFERENCES `issue_statuses`(`organization_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `issue_status_history` ADD CONSTRAINT `issue_status_history_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `reviews` ADD CONSTRAINT `reviews_organization_id_issue_id_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_decided_by_id_fkey` FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `outbox_events` ADD CONSTRAINT `outbox_events_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed: the default transitions for every workflow that already exists. Workspaces created later
-- get the same rows from seedIssueDefaults. Keep both lists in step with DEFAULT_TRANSITIONS in
-- packages/shared/src/workflow.ts.
-- The temporary table needs the same charset and collation as the real tables: without them it gets
-- the server default (utf8mb4_0900_ai_ci), and comparing its columns to `issue_statuses.category`
-- fails with error 1267 (illegal mix of collations).
CREATE TEMPORARY TABLE `_default_transitions` (
    `from_category` VARCHAR(16) NOT NULL,
    `to_category` VARCHAR(16) NOT NULL,
    `requires_reason` BOOLEAN NOT NULL
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO `_default_transitions` (`from_category`, `to_category`, `requires_reason`) VALUES
    ('backlog', 'todo', false),
    ('todo', 'backlog', false),
    ('todo', 'in_progress', false),
    ('in_progress', 'todo', false),
    ('in_progress', 'in_review', false),
    ('in_review', 'in_progress', true),
    ('in_review', 'testing', false),
    ('testing', 'in_progress', true),
    ('testing', 'done', false),
    ('done', 'in_progress', true);

INSERT INTO `workflow_transitions` (`id`, `organization_id`, `workflow_id`, `from_status_id`, `to_status_id`, `requires_reason`)
SELECT UUID(), a.`organization_id`, a.`workflow_id`, a.`id`, b.`id`, d.`requires_reason`
FROM `_default_transitions` d
JOIN `issue_statuses` a ON a.`category` = d.`from_category`
JOIN `issue_statuses` b ON b.`workflow_id` = a.`workflow_id` AND b.`category` = d.`to_category`;

DROP TEMPORARY TABLE `_default_transitions`;

-- Backfill: one history row for every issue that exists today, so each issue has a starting point.
INSERT INTO `issue_status_history` (`id`, `organization_id`, `issue_id`, `from_status_id`, `to_status_id`, `actor_id`, `reason`, `created_at`)
SELECT UUID(), i.`organization_id`, i.`id`, NULL, i.`status_id`, m.`user_id`, NULL, i.`created_at`
FROM `issues` i
LEFT JOIN `organization_members` m ON m.`id` = i.`reporter_id`;
