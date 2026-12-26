-- Phase I0: integration foundation. An organization switch per integration (off by default) and the
-- connections themselves. Secrets are stored only encrypted, in `secret`.

-- CreateTable
CREATE TABLE `integration_settings` (
    `organization_id` CHAR(36) NOT NULL,
    `kind` ENUM('slack', 'github', 'google', 'email_in') NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`organization_id`, `kind`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `integration_connections` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `kind` ENUM('slack', 'github', 'google', 'email_in') NOT NULL,
    `status` ENUM('active', 'disabled', 'error') NOT NULL DEFAULT 'active',
    `created_by_id` CHAR(36) NULL,
    `config` JSON NOT NULL,
    `secret` TEXT NULL,
    `last_used_at` DATETIME(3) NULL,
    `last_error` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `integration_connections_organization_id_id_key`(`organization_id`, `id`),
    INDEX `integration_connections_organization_id_kind_idx`(`organization_id`, `kind`),
    INDEX `integration_connections_created_by_id_idx`(`created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `integration_settings` ADD CONSTRAINT `integration_settings_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `integration_connections` ADD CONSTRAINT `integration_connections_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `integration_connections` ADD CONSTRAINT `integration_connections_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
