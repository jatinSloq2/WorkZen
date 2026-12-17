-- Phase 10, part 1: holiday calendars and holidays.

-- CreateTable
CREATE TABLE `holiday_calendars` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `team_id` CHAR(36) NULL,
    `scope_key` VARCHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `holiday_calendars_organization_id_team_id_key`(`organization_id`, `team_id`),
    UNIQUE INDEX `holiday_calendars_organization_id_scope_key_key`(`organization_id`, `scope_key`),
    UNIQUE INDEX `holiday_calendars_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `holidays` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `calendar_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `half_day` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `holidays_organization_id_date_idx`(`organization_id`, `date`),
    UNIQUE INDEX `holidays_calendar_id_date_key`(`calendar_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `holiday_calendars` ADD CONSTRAINT `holiday_calendars_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `holiday_calendars` ADD CONSTRAINT `holiday_calendars_organization_id_team_id_fkey` FOREIGN KEY (`organization_id`, `team_id`) REFERENCES `teams`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `holidays` ADD CONSTRAINT `holidays_organization_id_calendar_id_fkey` FOREIGN KEY (`organization_id`, `calendar_id`) REFERENCES `holiday_calendars`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
