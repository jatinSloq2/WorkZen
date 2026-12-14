-- Phase 3: departments, teams, team membership, profiles, skills and weekly capacity.

-- Child tables point at (organization_id, id), so a row can never reference another tenant's member or team.
-- CreateIndex
CREATE UNIQUE INDEX `organization_members_organization_id_id_key` ON `organization_members`(`organization_id`, `id`);

-- CreateTable
CREATE TABLE `departments` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `description` VARCHAR(280) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `departments_organization_id_name_key`(`organization_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `teams` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `department_id` CHAR(36) NULL,
    `name` VARCHAR(80) NOT NULL,
    `description` VARCHAR(280) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `teams_department_id_idx`(`department_id`),
    UNIQUE INDEX `teams_organization_id_name_key`(`organization_id`, `name`),
    UNIQUE INDEX `teams_organization_id_id_key`(`organization_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `team_members` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `team_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `role` ENUM('lead', 'member') NOT NULL DEFAULT 'member',
    `added_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `team_members_organization_id_member_id_idx`(`organization_id`, `member_id`),
    INDEX `team_members_team_id_role_idx`(`team_id`, `role`),
    UNIQUE INDEX `team_members_team_id_member_id_key`(`team_id`, `member_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_profiles` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `designation` VARCHAR(80) NULL,
    `department_id` CHAR(36) NULL,
    `reporting_manager_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `employee_profiles_organization_id_department_id_idx`(`organization_id`, `department_id`),
    INDEX `employee_profiles_reporting_manager_id_idx`(`reporting_manager_id`),
    UNIQUE INDEX `employee_profiles_organization_id_member_id_key`(`organization_id`, `member_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_skills` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `employee_skills_organization_id_name_idx`(`organization_id`, `name`),
    UNIQUE INDEX `employee_skills_member_id_name_key`(`member_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_capacity` (
    `id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `hours_per_week` DECIMAL(5, 2) NOT NULL,
    `effective_from` DATE NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `employee_capacity_organization_id_member_id_effective_from_idx`(`organization_id`, `member_id`, `effective_from`),
    UNIQUE INDEX `employee_capacity_member_id_effective_from_key`(`member_id`, `effective_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `departments` ADD CONSTRAINT `departments_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `teams` ADD CONSTRAINT `teams_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `teams` ADD CONSTRAINT `teams_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `team_members` ADD CONSTRAINT `team_members_organization_id_team_id_fkey` FOREIGN KEY (`organization_id`, `team_id`) REFERENCES `teams`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `team_members` ADD CONSTRAINT `team_members_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_profiles` ADD CONSTRAINT `employee_profiles_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_profiles` ADD CONSTRAINT `employee_profiles_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_profiles` ADD CONSTRAINT `employee_profiles_reporting_manager_id_fkey` FOREIGN KEY (`reporting_manager_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_skills` ADD CONSTRAINT `employee_skills_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_capacity` ADD CONSTRAINT `employee_capacity_organization_id_member_id_fkey` FOREIGN KEY (`organization_id`, `member_id`) REFERENCES `organization_members`(`organization_id`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
