-- Phase I5: Slack. One channel per project, and the messages waiting to be posted.

CREATE TABLE `slack_channel_links` (
    `organization_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `connection_id` CHAR(36) NOT NULL,
    `channel_id` VARCHAR(32) NOT NULL,
    `channel_name` VARCHAR(100) NOT NULL,
    `events` JSON NOT NULL,
    `last_error` VARCHAR(200) NULL,

    INDEX `slack_channel_links_org_connection_idx`(`organization_id`, `connection_id`),
    UNIQUE INDEX `slack_channel_links_org_project_idx`(`organization_id`, `project_id`),
    PRIMARY KEY (`project_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `slack_messages` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `text` VARCHAR(1000) NOT NULL,
    `target_member_id` CHAR(36) NULL,
    `status` ENUM('pending', 'sent', 'failed') NOT NULL DEFAULT 'pending',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `next_attempt_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `slack_messages_status_next_attempt_at_idx`(`status`, `next_attempt_at`),
    INDEX `slack_messages_org_project_idx`(`organization_id`, `project_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `slack_channel_links` ADD CONSTRAINT `slack_channel_links_connection_fkey` FOREIGN KEY (`organization_id`, `connection_id`) REFERENCES `integration_connections`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `slack_channel_links` ADD CONSTRAINT `slack_channel_links_project_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `slack_messages` ADD CONSTRAINT `slack_messages_link_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `slack_channel_links`(`organization_id`, `project_id`) ON DELETE CASCADE ON UPDATE CASCADE;
