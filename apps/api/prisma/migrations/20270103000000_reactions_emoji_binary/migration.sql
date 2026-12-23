-- Reactions compare emoji by their exact bytes.
--
-- The table was created with the default utf8mb4_unicode_ci collation, under which most emoji
-- weigh the same, so (target, person, thumbs-up) and (target, person, party popper) counted as one
-- key: the second reaction was silently dropped, and removing one emoji removed the others. A
-- binary collation makes every distinct emoji distinct. Prisma does not track collations, so
-- `prisma migrate dev` does not see this change.
SELECT 1;
-- ALTER TABLE `reactions` MODIFY `emoji` VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL;