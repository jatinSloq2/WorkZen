-- Phase 10, part 3: the weekdays a person works, kept on each capacity entry.
-- A bit mask: Monday is 1, Tuesday 2, Wednesday 4, Thursday 8, Friday 16, Saturday 32, Sunday 64.
-- Every existing row gets Monday to Friday (31), so nothing changes for entries made before this.

-- AlterTable
ALTER TABLE `employee_capacity` ADD COLUMN `working_days` TINYINT UNSIGNED NOT NULL DEFAULT 31;
