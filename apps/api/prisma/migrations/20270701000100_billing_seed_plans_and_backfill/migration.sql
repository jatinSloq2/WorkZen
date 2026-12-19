-- Phase 15: the catalogue and the Free subscription for every existing organization.
--
-- PRICES ARE PLACEHOLDERS (project.md section 12). Confirm them with real customers before
-- launch. They are data: change a row in `plans`, never the code. Amounts are whole paise.
-- Enterprise has no list price and no limit, and is not self-serve (contact us).
INSERT INTO `plans` (`id`, `code`, `name`, `monthly_price_paise`, `member_limit`, `is_public`, `position`, `updated_at`) VALUES
    (UUID(), 'free', 'Free', 0, 3, true, 1, CURRENT_TIMESTAMP(3)),
    (UUID(), 'starter', 'Starter', 29900, 5, true, 2, CURRENT_TIMESTAMP(3)),
    (UUID(), 'growth', 'Growth', 79900, 15, true, 3, CURRENT_TIMESTAMP(3)),
    (UUID(), 'business', 'Business', 199900, 50, true, 4, CURRENT_TIMESTAMP(3)),
    (UUID(), 'enterprise', 'Enterprise', NULL, NULL, true, 5, CURRENT_TIMESTAMP(3));

-- Every organization that exists before this migration starts on Free. Nobody loses anything:
-- the limit only ever stops NEW members from being added.
INSERT INTO `subscriptions` (`id`, `organization_id`, `plan_id`, `status`, `updated_at`)
SELECT UUID(), o.`id`, p.`id`, 'active', CURRENT_TIMESTAMP(3)
FROM `organizations` o
CROSS JOIN `plans` p
WHERE p.`code` = 'free';
