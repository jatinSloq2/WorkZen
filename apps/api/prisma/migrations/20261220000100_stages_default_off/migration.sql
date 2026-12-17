-- Phase 7 decision: review and testing are OFF until Phase 9, when the review screens exist.
-- With review on and no way to approve, Done would be unreachable. Phase 9 flips the default back
-- to true with a new migration (and decides what happens to existing projects).
ALTER TABLE `projects`
    ALTER COLUMN `review_required` SET DEFAULT false,
    ALTER COLUMN `testing_required` SET DEFAULT false;

UPDATE `projects` SET `review_required` = false, `testing_required` = false;
