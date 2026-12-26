-- Phase I2: outgoing webhooks. A per-organization switch (off by default), subscriptions, and one
-- row per event and subscription, which is both the outbox and the delivery log.

-- CreateTable
CREATE TABLE `webhook_settings` (
    `organization_id` CHAR(36) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`organization_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_subscriptions` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `name` VARCHAR(80) NOT NULL,
    `url` VARCHAR(2000) NOT NULL,
    `events` JSON NOT NULL,
    `project_id` CHAR(36) NULL,
    `secret` TEXT NULL,
    `status` ENUM('active', 'paused', 'disabled') NOT NULL DEFAULT 'active',
    `consecutive_failures` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `webhook_subscriptions_organization_id_id_key`(`organization_id`, `id`),
    INDEX `webhook_subscriptions_organization_id_status_idx`(`organization_id`, `status`),
    INDEX `webhook_subscriptions_organization_id_project_id_idx`(`organization_id`, `project_id`),
    INDEX `webhook_subscriptions_created_by_id_idx`(`created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_deliveries` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `subscription_id` CHAR(36) NOT NULL,
    `event_id` CHAR(36) NOT NULL,
    `event_type` VARCHAR(32) NOT NULL,
    `project_id` CHAR(36) NULL,
    `payload` JSON NOT NULL,
    `status` ENUM('pending', 'delivered', 'failed') NOT NULL DEFAULT 'pending',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `next_attempt_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `response_status` INTEGER NULL,
    `response_body` VARCHAR(500) NULL,
    `error` VARCHAR(300) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `delivered_at` DATETIME(3) NULL,

    UNIQUE INDEX `webhook_deliveries_event_id_subscription_id_key`(`event_id`, `subscription_id`),
    INDEX `webhook_deliveries_status_next_attempt_at_idx`(`status`, `next_attempt_at`),
    INDEX `webhook_deliveries_org_subscription_created_idx`(`organization_id`, `subscription_id`, `created_at`),
    INDEX `webhook_deliveries_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `webhook_settings` ADD CONSTRAINT `webhook_settings_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_subscriptions` ADD CONSTRAINT `webhook_subscriptions_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_subscriptions` ADD CONSTRAINT `webhook_subscriptions_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_subscriptions` ADD CONSTRAINT `webhook_subscriptions_project_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_subscription_fkey` FOREIGN KEY (`organization_id`, `subscription_id`) REFERENCES `webhook_subscriptions`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
