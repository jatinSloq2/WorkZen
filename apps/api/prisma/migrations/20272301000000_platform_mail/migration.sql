-- CreateTable
CREATE TABLE `platform_mail_account` (
    `id` VARCHAR(16) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `refresh_token_enc` TEXT NOT NULL,
    `connected_by_email` VARCHAR(255) NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
