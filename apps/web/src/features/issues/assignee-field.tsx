'use client';

import { scopeFor } from '@work/shared';
import { UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useOrg } from '@/features/organizations/org-context';
import { PersonField } from '@/features/projects/person-field';

type Person = { id: string; name: string } | null;

/**
 * Who an issue is assigned to. Owners, admins, managers and team leads search the member list
 * (the server applies their narrower rules and says why a choice is refused). An employee can
 * only assign themselves, so they get one button instead.
 */
export function AssigneeField({
  value,
  onChange,
  myName,
  label = 'Assignee',
  error,
}: {
  value: Person;
  onChange: (value: Person) => void;
  /** The viewer's own name, for the self-assign button. */
  myName: string;
  label?: string;
  error?: string;
}) {
  const { organization } = useOrg();
  const scope = scopeFor(organization.role, 'issues.assign');
  if (scope === null) {
    return <p className="text-[13px] text-muted-foreground">{value ? value.name : 'Unassigned'}</p>;
  }
  if (scope === 'self') {
    const mine = value?.id === organization.memberId;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3 text-[13px]">
          <span className={value ? 'font-semibold' : 'text-muted-foreground'}>
            {value?.name ?? 'Unassigned'}
          </span>
          {mine ? (
            <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
              Unassign me
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onChange({ id: organization.memberId, name: myName })}
            >
              <UserRound className="size-4" aria-hidden /> Assign to me
            </Button>
          )}
        </div>
        {error && <p className="text-[13px] text-danger">{error}</p>}
      </div>
    );
  }
  return (
    <PersonField
      label={label}
      value={value}
      onChange={onChange}
      emptyText="Unassigned"
      error={error}
    />
  );
}
