-- Phase 9, part 2: review and testing are ON for NEW projects.
-- Only the column defaults change. Existing projects keep the value they have (Phase 7 set them
-- off); owners and admins switch them on per project in the project settings.

-- AlterTable
ALTER TABLE `projects`
    ALTER COLUMN `review_required` SET DEFAULT true,
    ALTER COLUMN `testing_required` SET DEFAULT true;
