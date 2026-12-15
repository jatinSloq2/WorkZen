import type { CreateLabelInput, LabelDto, UpdateLabelInput } from '@work/shared';
import { MAX_LABELS } from '@work/shared';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as repo from './labels.repository';

const notFound = () => new AppError(404, 'LABEL_NOT_FOUND', 'Label not found');
const nameTaken = () =>
  fieldError(409, 'LABEL_NAME_TAKEN', 'name', 'Another label in this workspace has this name');

const toDto = (l: { id: string; name: string; color: string }): LabelDto => ({
  id: l.id,
  name: l.name,
  color: l.color,
});

export async function list(ctx: OrgContext) {
  const rows = await repo.listLabels(ctx.organization.id);
  return { labels: rows.map((l) => ({ ...toDto(l), issueCount: l._count.issues })) };
}

export async function create(ctx: OrgContext, input: CreateLabelInput) {
  const { organization, user } = ctx;
  if ((await repo.countLabels(organization.id)) >= MAX_LABELS) {
    throw new AppError(409, 'LABEL_LIMIT', `A workspace can have up to ${MAX_LABELS} labels`);
  }
  try {
    const label = await prisma.$transaction(async (tx) => {
      const row = await repo.createLabel(
        { organizationId: organization.id, name: input.name, color: input.color },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'label.created',
        resourceType: 'label',
        resourceId: row.id,
        metadata: { name: row.name },
      });
      return row;
    });
    return toDto(label);
  } catch (err) {
    if (isUniqueViolation(err)) throw nameTaken();
    throw err;
  }
}

export async function update(ctx: OrgContext, labelId: string, input: UpdateLabelInput) {
  const { organization, user } = ctx;
  const label = await repo.findLabel(organization.id, labelId);
  if (!label) throw notFound();
  const data: { name?: string; color?: string } = {};
  if (input.name !== undefined && input.name !== label.name) data.name = input.name;
  if (input.color !== undefined && input.color !== label.color) data.color = input.color;
  if (Object.keys(data).length === 0) return toDto(label);
  try {
    const row = await prisma.$transaction(async (tx) => {
      const updated = await repo.updateLabel(label.id, data, tx);
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'label.updated',
        resourceType: 'label',
        resourceId: label.id,
        metadata: { name: updated.name, fields: Object.keys(data) },
      });
      return updated;
    });
    return toDto(row);
  } catch (err) {
    if (isUniqueViolation(err)) throw nameTaken();
    throw err;
  }
}

/** Removes the label from every issue that has it. The issues themselves are untouched. */
export async function remove(ctx: OrgContext, labelId: string) {
  const { organization, user } = ctx;
  const label = await repo.findLabel(organization.id, labelId);
  if (!label) throw notFound();
  await prisma.$transaction(async (tx) => {
    await repo.deleteLabel(label.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'label.deleted',
      resourceType: 'label',
      resourceId: label.id,
      metadata: { name: label.name },
    });
  });
}
