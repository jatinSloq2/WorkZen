-- Phase 6, part 1: epics and the issue hierarchy.

-- AlterTable
-- When false (the default), a parent issue cannot be Done while it has open children.
ALTER TABLE `projects` ADD COLUMN `allow_done_with_open_children` BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
-- Children of an issue within a workspace: epic progress, the depth check and the Trash screen.
CREATE INDEX `issues_organization_id_parent_id_idx` ON `issues`(`organization_id`, `parent_id`);

-- Backfill: every workspace that already exists gets the Epic type, the same one a new workspace
-- gets when it is created (see issues.defaults.ts). Skips a workspace that already has a type
-- called Epic, so the unique (organization_id, name) index cannot fail.
INSERT INTO `issue_types` (`id`, `organization_id`, `name`, `icon`, `position`)
SELECT UUID(), o.`id`, 'Epic', 'epic', 4
FROM `organizations` o
WHERE NOT EXISTS (
    SELECT 1 FROM `issue_types` t WHERE t.`organization_id` = o.`id` AND t.`name` = 'Epic'
);
