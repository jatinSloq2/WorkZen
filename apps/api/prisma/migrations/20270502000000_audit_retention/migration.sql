-- Phase 13A, part 4: how long a workspace keeps its audit log.
-- NULL keeps entries forever (the default for every existing workspace).

-- AlterTable
ALTER TABLE `organizations` ADD COLUMN `audit_retention_days` INTEGER NULL;
