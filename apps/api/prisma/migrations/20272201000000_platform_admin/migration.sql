-- Platform admin, first version: staff of the product owner manage the service across companies.
-- `platform_staff` holds who is staff (created only by apps/api/scripts/platform-staff.ts).
-- `platform_audit_log` records every staff action; it has no foreign key to organizations so an
-- entry outlives a deleted workspace. Suspension is three columns on `organizations`.

-- CreateTable
CREATE TABLE `platform_staff` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `role` ENUM('viewer', 'operator') NOT NULL DEFAULT 'viewer',
    `note` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `disabled_at` DATETIME(3) NULL,

    UNIQUE INDEX `platform_staff_user_id_key`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `platform_audit_log` (
    `id` CHAR(36) NOT NULL,
    `staff_user_id` CHAR(36) NULL,
    `staff_email` VARCHAR(255) NOT NULL,
    `action` VARCHAR(48) NOT NULL,
    `organization_id` CHAR(36) NULL,
    `reason` VARCHAR(300) NULL,
    `metadata` JSON NULL,
    `ip` VARCHAR(45) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `platform_audit_log_created_at_idx`(`created_at`),
    INDEX `platform_audit_log_organization_id_created_at_idx`(`organization_id`, `created_at`),
    INDEX `platform_audit_log_staff_user_id_idx`(`staff_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable
ALTER TABLE `organizations`
    ADD COLUMN `suspended_at` DATETIME(3) NULL,
    ADD COLUMN `suspended_reason` VARCHAR(300) NULL,
    ADD COLUMN `suspended_by_staff_id` CHAR(36) NULL;

-- CreateIndex
CREATE INDEX `organizations_suspended_at_idx` ON `organizations`(`suspended_at`);

-- CreateIndex
CREATE INDEX `organizations_suspended_by_staff_id_idx` ON `organizations`(`suspended_by_staff_id`);

-- AddForeignKey
ALTER TABLE `platform_staff` ADD CONSTRAINT `platform_staff_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `platform_audit_log` ADD CONSTRAINT `platform_audit_log_staff_user_id_fkey` FOREIGN KEY (`staff_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `organizations` ADD CONSTRAINT `organizations_suspended_by_staff_id_fkey` FOREIGN KEY (`suspended_by_staff_id`) REFERENCES `platform_staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
