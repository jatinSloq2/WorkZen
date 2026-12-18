-- Phase 9, part 1: the review flow. The reviews table stays THE approval record; it gets new
-- columns and one new kind of entry (a request). Projects get the self-approval switch.

-- AlterTable
ALTER TABLE `reviews`
    MODIFY `decision` ENUM('approved', 'changes_requested', 'requested') NOT NULL,
    ADD COLUMN `reviewer_id` CHAR(36) NULL,
    ADD COLUMN `requested_by_id` CHAR(36) NULL,
    ADD COLUMN `self_approved` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `projects` ADD COLUMN `allow_self_approval` BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX `reviews_reviewer_id_idx` ON `reviews`(`reviewer_id`);

-- CreateIndex
CREATE INDEX `reviews_requested_by_id_idx` ON `reviews`(`requested_by_id`);

-- AddForeignKey
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_requested_by_id_fkey` FOREIGN KEY (`requested_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_reviewer_id_fkey` FOREIGN KEY (`reviewer_id`) REFERENCES `organization_members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
