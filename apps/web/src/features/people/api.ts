import type {
  CapacityDto,
  Paginated,
  PeopleListQuery,
  PersonDetailDto,
  PersonDto,
  SetCapacityInput,
  UpdateEmployeeProfileInput,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

export type PeopleQuery = Partial<
  Pick<
    PeopleListQuery,
    'page' | 'pageSize' | 'q' | 'departmentId' | 'teamId' | 'skill' | 'sort' | 'order'
  >
>;

const base = (orgId: string, memberId: string) => `/organizations/${orgId}/people/${memberId}`;

export const peopleApi = {
  list: (orgId: string, query: PeopleQuery) =>
    api<Paginated<PersonDto>>(`/organizations/${orgId}/people${queryString(query)}`),
  get: (orgId: string, memberId: string) =>
    api<{ person: PersonDetailDto }>(base(orgId, memberId)).then((r) => r.person),
  update: (orgId: string, memberId: string, body: UpdateEmployeeProfileInput) =>
    api<{ person: PersonDetailDto }>(base(orgId, memberId), { method: 'PATCH', body }).then(
      (r) => r.person,
    ),
  capacity: (orgId: string, memberId: string) =>
    api<{ capacity: CapacityDto }>(`${base(orgId, memberId)}/capacity`).then((r) => r.capacity),
  setCapacity: (orgId: string, memberId: string, body: SetCapacityInput) =>
    api<{ capacity: CapacityDto }>(`${base(orgId, memberId)}/capacity`, {
      method: 'PUT',
      body,
    }).then((r) => r.capacity),
  removeCapacity: (orgId: string, memberId: string, entryId: string) =>
    api<{ capacity: CapacityDto }>(`${base(orgId, memberId)}/capacity/${entryId}`, {
      method: 'DELETE',
    }).then((r) => r.capacity),
};
