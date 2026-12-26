ALTER TABLE `org_subscriptions` ADD COLUMN `paid_until` DATETIME(3) NULL;

CREATE TABLE `payments` (
  `id` CHAR(36) NOT NULL,
  `organization_id` CHAR(36) NOT NULL,
  `plan_id` CHAR(36) NOT NULL,
  `plan_name` VARCHAR(60) NOT NULL,
  `order_id` VARCHAR(64) NOT NULL,
  `payment_id` VARCHAR(64) NULL,
  `amount` INTEGER NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `paid_at` DATETIME(3) NULL,
  UNIQUE INDEX `payments_order_id_key`(`order_id`),
  INDEX `payments_organization_id_paid_at_idx`(`organization_id`, `paid_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- The default plan is now free for good. Admins can still give it trial days.
UPDATE `plans` SET `name` = 'Free', `description` = 'For small teams getting started.',
  `price_monthly` = 0, `trial_days` = NULL WHERE `code` = 'trial';
UPDATE `org_subscriptions` s JOIN `plans` p ON p.`id` = s.`plan_id`
  SET s.`trial_ends_at` = NULL WHERE p.`code` = 'trial';

-- Three paid plans. Prices are in rupees per month and can be edited by platform admins.
INSERT INTO `plans` (`id`,`code`,`name`,`description`,`price_monthly`,`max_members`,`max_projects`)
  VALUES (UUID(),'starter','Starter','For a small team.',499,10,10);
UPDATE `plans` SET `price_monthly` = 1499 WHERE `code` = 'team' AND `price_monthly` IS NULL;
UPDATE `plans` SET `price_monthly` = 3999 WHERE `code` = 'business' AND `price_monthly` IS NULL;
