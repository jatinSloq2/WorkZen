import type { FilterCustomField } from '@work/shared';
import * as customFieldsRepo from '../custom-fields/custom-fields.repository';

/** The workspace's live custom fields, by id, as the filter needs to know them. */
export async function customFieldMap(organizationId: string): Promise<Map<string, FilterCustomField>> {
  const rows = await customFieldsRepo.listDefinitions(organizationId, false);
  return new Map(rows.map((d) => [d.id, { id: d.id, name: d.name, type: d.type }]));
}
