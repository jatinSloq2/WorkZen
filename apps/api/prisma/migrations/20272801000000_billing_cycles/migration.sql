ALTER TABLE `plans` ADD COLUMN `price_quarterly` INTEGER NULL, ADD COLUMN `price_yearly` INTEGER NULL;
ALTER TABLE `org_subscriptions` ADD COLUMN `cycle` VARCHAR(10) NULL, ADD COLUMN `day_rate` DOUBLE NULL;
ALTER TABLE `payments` ADD COLUMN `quote` JSON NULL;

-- Starting discounts: about 10% quarterly and 20% yearly. Platform admins can change them.
UPDATE `plans` SET `price_quarterly` = 1347, `price_yearly` = 4790 WHERE `code` = 'starter';
UPDATE `plans` SET `price_quarterly` = 4047, `price_yearly` = 14390 WHERE `code` = 'team';
UPDATE `plans` SET `price_quarterly` = 10797, `price_yearly` = 38390 WHERE `code` = 'business';
UPDATE `org_subscriptions` SET `cycle` = 'monthly' WHERE `paid_until` IS NOT NULL;
