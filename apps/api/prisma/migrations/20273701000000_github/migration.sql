-- Phase I4: GitHub link. Names, numbers, titles and states only; no source code.

CREATE TABLE `github_installations` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `connection_id` CHAR(36) NOT NULL,
    `installation_id` BIGINT NOT NULL,
    `account_login` VARCHAR(100) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `github_installations_installation_id_key`(`installation_id`),
    UNIQUE INDEX `github_installations_organization_id_id_key`(`organization_id`, `id`),
    INDEX `github_installations_organization_id_connection_id_idx`(`organization_id`, `connection_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `github_repositories` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `installation_row_id` CHAR(36) NOT NULL,
    `github_id` BIGINT NOT NULL,
    `full_name` VARCHAR(200) NOT NULL,
    `private` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `github_repositories_organization_id_github_id_key`(`organization_id`, `github_id`),
    UNIQUE INDEX `github_repositories_organization_id_id_key`(`organization_id`, `id`),
    INDEX `github_repositories_org_installation_idx`(`organization_id`, `installation_row_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `project_repositories` (
    `organization_id` CHAR(36) NOT NULL,
    `project_id` CHAR(36) NOT NULL,
    `repository_id` CHAR(36) NOT NULL,
    `linked_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `project_repositories_organization_id_project_id_idx`(`organization_id`, `project_id`),
    INDEX `project_repositories_organization_id_repository_id_idx`(`organization_id`, `repository_id`),
    INDEX `project_repositories_linked_by_id_idx`(`linked_by_id`),
    PRIMARY KEY (`project_id`, `repository_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `issue_branches` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `repository_id` CHAR(36) NOT NULL,
    `name` VARCHAR(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `source` ENUM('manual', 'automatic') NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `issue_branches_issue_id_repository_id_name_key`(`issue_id`, `repository_id`, `name`),
    INDEX `issue_branches_organization_id_issue_id_idx`(`organization_id`, `issue_id`),
    INDEX `issue_branches_organization_id_repository_id_idx`(`organization_id`, `repository_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `issue_pull_requests` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `repository_id` CHAR(36) NOT NULL,
    `number` INTEGER NOT NULL,
    `title` VARCHAR(300) NOT NULL,
    `author_login` VARCHAR(100) NOT NULL,
    `state` ENUM('open', 'draft', 'merged', 'closed') NOT NULL,
    `url` VARCHAR(500) NOT NULL,
    `changed_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `issue_pull_requests_issue_id_repository_id_number_key`(`issue_id`, `repository_id`, `number`),
    INDEX `issue_pull_requests_organization_id_issue_id_idx`(`organization_id`, `issue_id`),
    INDEX `issue_pull_requests_org_repository_number_idx`(`organization_id`, `repository_id`, `number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `github_webhook_deliveries` (
    `delivery_id` VARCHAR(64) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `github_webhook_deliveries_organization_id_idx`(`organization_id`),
    PRIMARY KEY (`delivery_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `github_installations` ADD CONSTRAINT `github_installations_connection_fkey` FOREIGN KEY (`organization_id`, `connection_id`) REFERENCES `integration_connections`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `github_repositories` ADD CONSTRAINT `github_repositories_installation_fkey` FOREIGN KEY (`organization_id`, `installation_row_id`) REFERENCES `github_installations`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `project_repositories` ADD CONSTRAINT `project_repositories_project_fkey` FOREIGN KEY (`organization_id`, `project_id`) REFERENCES `projects`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `project_repositories` ADD CONSTRAINT `project_repositories_repository_fkey` FOREIGN KEY (`organization_id`, `repository_id`) REFERENCES `github_repositories`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `project_repositories` ADD CONSTRAINT `project_repositories_linked_by_id_fkey` FOREIGN KEY (`linked_by_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `issue_branches` ADD CONSTRAINT `issue_branches_issue_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `issue_branches` ADD CONSTRAINT `issue_branches_repository_fkey` FOREIGN KEY (`organization_id`, `repository_id`) REFERENCES `github_repositories`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `issue_pull_requests` ADD CONSTRAINT `issue_pull_requests_issue_fkey` FOREIGN KEY (`organization_id`, `issue_id`) REFERENCES `issues`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `issue_pull_requests` ADD CONSTRAINT `issue_pull_requests_repository_fkey` FOREIGN KEY (`organization_id`, `repository_id`) REFERENCES `github_repositories`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `github_webhook_deliveries` ADD CONSTRAINT `github_webhook_deliveries_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
