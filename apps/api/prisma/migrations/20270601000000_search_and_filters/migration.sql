-- Phase 11A: search and the filter builder. Indexes only: no table is created or changed.
--
-- The FULLTEXT indexes serve global search (Prisma's `search` filter, MATCH ... AGAINST in
-- boolean mode). Adding the first FULLTEXT index to an InnoDB table rebuilds it, which locks the
-- table for writes while it runs; do this outside peak hours on a large database.

-- CreateIndex
CREATE INDEX `issues_organization_id_updated_at_idx` ON `issues`(`organization_id`, `updated_at`);

-- CreateIndex
CREATE INDEX `issues_organization_id_created_at_idx` ON `issues`(`organization_id`, `created_at`);

-- CreateIndex
CREATE INDEX `issues_organization_id_type_id_idx` ON `issues`(`organization_id`, `type_id`);

-- CreateIndex
CREATE INDEX `custom_field_values_field_id_number_value_idx` ON `custom_field_values`(`field_id`, `number_value`);

-- CreateIndex
CREATE INDEX `custom_field_values_field_id_date_value_idx` ON `custom_field_values`(`field_id`, `date_value`);

-- CreateIndex
CREATE FULLTEXT INDEX `issues_title_idx` ON `issues`(`title`);

-- CreateIndex
CREATE FULLTEXT INDEX `issues_description_idx` ON `issues`(`description`);

-- CreateIndex
CREATE FULLTEXT INDEX `comments_body_text_idx` ON `comments`(`body_text`);
