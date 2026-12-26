CREATE TABLE `plans` (
  `id` CHAR(36) NOT NULL,
  `code` VARCHAR(32) NOT NULL,
  `name` VARCHAR(60) NOT NULL,
  `description` VARCHAR(200) NOT NULL,
  `price_monthly` INTEGER NULL,
  `currency` CHAR(3) NOT NULL DEFAULT 'INR',
  `max_members` INTEGER NULL,
  `max_projects` INTEGER NULL,
  `trial_days` INTEGER NULL,
  `active` BOOLEAN NOT NULL DEFAULT true,
  `organization_id` CHAR(36) NULL,
  UNIQUE INDEX `plans_code_key`(`code`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `org_subscriptions` (
  `organization_id` CHAR(36) NOT NULL,
  `plan_id` CHAR(36) NOT NULL,
  `trial_ends_at` DATETIME(3) NULL,
  PRIMARY KEY (`organization_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `plans` (`id`,`code`,`name`,`description`,`max_members`,`max_projects`,`trial_days`) VALUES
  (UUID(),'trial','Free trial','Try Workhuddle with a small team.',5,3,14),
  (UUID(),'team','Team','For a growing team.',25,25,NULL),
  (UUID(),'business','Business','For several teams.',100,200,NULL);

-- Workspaces that already exist get 30 days from today, so nobody is locked out by this release.
INSERT INTO `org_subscriptions` (`organization_id`,`plan_id`,`trial_ends_at`)
  SELECT o.`id`, p.`id`, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 30 DAY)
  FROM `organizations` o JOIN `plans` p ON p.`code` = 'trial';
