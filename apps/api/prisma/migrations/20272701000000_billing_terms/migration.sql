ALTER TABLE `org_subscriptions` ADD COLUMN `terms` JSON NULL;
ALTER TABLE `payments` ADD COLUMN `terms` JSON NULL;

-- Freeze what paid workspaces have today. The free plan keeps following its live row.
UPDATE `org_subscriptions` s JOIN `plans` p ON p.`id` = s.`plan_id`
  SET s.`terms` = JSON_OBJECT('name', p.`name`, 'priceMonthly', p.`price_monthly`,
    'currency', p.`currency`, 'maxMembers', p.`max_members`, 'maxProjects', p.`max_projects`)
  WHERE p.`code` <> 'trial';
