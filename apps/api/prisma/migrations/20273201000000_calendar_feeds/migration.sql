-- Phase I3: calendar feeds (iCal). A per-organization switch (off by default) and one secret link
-- per member and kind. Only a hash of the link's token is stored.

-- CreateTable
CREATE TABLE `calendar_settings` (
    `organization_id` CHAR(36) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`organization_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `calendar_feeds` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `kind` ENUM('my_due', 'my_time_off', 'team_time_off', 'holidays') NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `last_used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `calendar_feeds_token_hash_key`(`token_hash`),
    UNIQUE INDEX `calendar_feeds_member_id_kind_key`(`member_id`, `kind`),
    INDEX `calendar_feeds_organization_id_member_id_idx`(`organization_id`, `member_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `calendar_settings` ADD CONSTRAINT `calendar_settings_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `calendar_feeds` ADD CONSTRAINT `calendar_feeds_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `calendar_feeds` ADD CONSTRAINT `calendar_feeds_member_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
