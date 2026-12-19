-- Phase 15: billing tables. plans and webhook_events are global (provider and catalogue data);
-- subscriptions and payments belong to an organization.

-- CreateTable
CREATE TABLE `plans` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(64) NOT NULL,
    `monthly_price_paise` INTEGER NULL,
    `member_limit` INTEGER NULL,
    `is_public` BOOLEAN NOT NULL DEFAULT true,
    `position` INTEGER NOT NULL DEFAULT 0,
    `provider_plan_ids` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `plans_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscriptions` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `status` ENUM('trialing', 'active', 'past_due', 'canceled') NOT NULL DEFAULT 'active',
    `current_period_start` DATETIME(3) NULL,
    `current_period_end` DATETIME(3) NULL,
    `cancel_at_period_end` BOOLEAN NOT NULL DEFAULT false,
    `canceled_at` DATETIME(3) NULL,
    `grace_ends_at` DATETIME(3) NULL,
    `provider` VARCHAR(32) NULL,
    `provider_customer_id` VARCHAR(64) NULL,
    `provider_subscription_id` VARCHAR(64) NULL,
    `pending_plan_id` CHAR(36) NULL,
    `pending_provider_subscription_id` VARCHAR(64) NULL,
    `last_event_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscriptions_organization_id_key`(`organization_id`),
    UNIQUE INDEX `subscriptions_provider_subscription_id_key`(`provider_subscription_id`),
    UNIQUE INDEX `subscriptions_pending_provider_subscription_id_key`(`pending_provider_subscription_id`),
    INDEX `subscriptions_status_grace_ends_at_idx`(`status`, `grace_ends_at`),
    INDEX `subscriptions_cancel_at_period_end_current_period_end_idx`(`cancel_at_period_end`, `current_period_end`),
    UNIQUE INDEX `subscriptions_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `subscription_id` CHAR(36) NOT NULL,
    `provider` VARCHAR(32) NOT NULL,
    `provider_payment_id` VARCHAR(64) NOT NULL,
    `provider_invoice_ref` VARCHAR(64) NULL,
    `plan_code` VARCHAR(32) NULL,
    `amount_paise` INTEGER NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'INR',
    `status` ENUM('succeeded', 'failed') NOT NULL,
    `paid_at` DATETIME(3) NULL,
    `failure_reason` VARCHAR(255) NULL,
    `event_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payments_organization_id_created_at_idx`(`organization_id`, `created_at`),
    INDEX `payments_subscription_id_idx`(`subscription_id`),
    UNIQUE INDEX `payments_provider_provider_payment_id_status_key`(`provider`, `provider_payment_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_events` (
    `id` CHAR(36) NOT NULL,
    `provider` VARCHAR(32) NOT NULL,
    `provider_event_id` VARCHAR(128) NOT NULL,
    `type` VARCHAR(96) NOT NULL,
    `payload` JSON NOT NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processed_at` DATETIME(3) NULL,
    `error` VARCHAR(500) NULL,

    INDEX `webhook_events_processed_at_idx`(`processed_at`),
    UNIQUE INDEX `webhook_events_provider_provider_event_id_key`(`provider`, `provider_event_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_pending_plan_id_fkey` FOREIGN KEY (`pending_plan_id`) REFERENCES `plans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_organization_id_subscription_id_fkey` FOREIGN KEY (`organization_id`, `subscription_id`) REFERENCES `subscriptions`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
