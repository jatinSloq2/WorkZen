'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { planSchema, type PlanDto } from '@work/shared';
import { useState } from 'react';
import { PageHeader } from '@/components/layout/page';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Combobox } from '@/components/ui/combobox';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { platformApi } from '@/features/platform/api';
import { toast } from 'sonner';
import { QueryBoundary } from '@/features/platform/platform-shell';
import { billingApi } from './api';

const fields = [
  ['code', 'Code'],
  ['name', 'Name'],
  ['description', 'Description'],
  ['priceMonthly', 'Monthly price'],
  ['priceQuarterly', 'Quarterly price'],
  ['priceYearly', 'Yearly price'],
  ['priceQuarterly', 'Quarterly price'],
  ['priceYearly', 'Yearly price'],
  ['currency', 'Currency'],
  ['maxMembers', 'Member limit'],
  ['maxProjects', 'Project limit'],
  ['trialDays', 'Trial days'],
  ['organizationId', 'Only for workspace ID'],
] as const;
const numbers = [
  'priceMonthly',
  'priceQuarterly',
  'priceYearly',
  'priceQuarterly',
  'priceYearly',
  'maxMembers',
  'maxProjects',
  'trialDays',
];

function PlanForm({ plan }: { plan?: PlanDto }) {
  const client = useQueryClient();
  const [workspace, setWorkspace] = useState(plan?.organizationId ?? '');
  const workspaces = useWorkspaceOptions();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const value = Object.fromEntries(
      fields.map(([key]) => {
        if (key === 'organizationId') return [key, workspace || null];
        const text = String(data.get(key) ?? '').trim();
        if (numbers.includes(key)) return [key, text === '' ? null : Number(text)];
        return [key, text];
      }),
    );
    const parsed = planSchema.safeParse({ ...value, active: data.has('active') });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return toast.error(`${issue?.path.join('.')}: ${issue?.message}`);
    }
    try {
      const saved = await billingApi.save(parsed.data, plan?.id);
      if (data.has('assignNow') && saved.organizationId) {
        await billingApi.assign(saved.organizationId, saved.id);
      }
      await client.invalidateQueries({ queryKey: ['plans'] });
      if (!plan) {
        form.reset();
        setWorkspace('');
      }
      toast.success('Plan saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Not saved');
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{plan ? plan.name : 'New or custom plan'}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4 md:grid-cols-3">
          {fields
            .filter(([key]) => key !== 'organizationId')
            .map(([key, label]) => (
              <Label key={key} className="space-y-1">
                <span>{label}</span>
                <Input
                  name={key}
                  type={numbers.includes(key) ? 'number' : 'text'}
                  min={0}
                  defaultValue={plan?.[key] ?? (key === 'currency' ? 'INR' : '')}
                />
              </Label>
            ))}
          <div className="space-y-1 md:col-span-2">
            <p className="text-sm font-semibold">Only for this workspace</p>
            <Combobox
              value={workspace}
              onValueChange={setWorkspace}
              options={[{ value: '', label: 'Every workspace (public plan)' }, ...workspaces]}
              placeholder="Search workspaces"
            />
          </div>
          <Label className="flex items-center gap-2">
            <Checkbox name="active" defaultChecked={plan?.active ?? true} /> Active
          </Label>
          <Label className="flex items-center gap-2 md:col-span-2">
            <Checkbox name="assignNow" /> Assign to that workspace when saved
          </Label>
          <div className="md:col-span-3">
            <Button type="submit">Save plan</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Assign({ plans }: { plans: PlanDto[] }) {
  const workspaces = useWorkspaceOptions();
  const [orgId, setOrgId] = useState('');
  const [planId, setPlanId] = useState(plans[0]?.id ?? '');

  return (
    <Card variant="neo">
      <CardHeader>
        <CardTitle>Assign a plan to a workspace</CardTitle>
      </CardHeader>
      <CardContent className="grid items-end gap-4 md:grid-cols-[1fr_1fr_auto]">
        <Combobox
          value={orgId}
          onValueChange={setOrgId}
          options={workspaces}
          placeholder="Search workspaces"
        />
        <SelectField
          aria-label="Plan"
          value={planId}
          onValueChange={setPlanId}
          options={plans.map((p) => ({ value: p.id, label: p.name }))}
        />
        <Button
          disabled={!orgId}
          onClick={() =>
            billingApi.assign(orgId, planId).then(
              () => void toast.success('Plan assigned'),
              (e: Error) => void toast.error(e.message),
            )
          }
        >
          Assign plan
        </Button>
      </CardContent>
    </Card>
  );
}

function useWorkspaceOptions() {
  const { data } = useQuery({
    queryKey: ['plans', 'workspaces'],
    queryFn: () => platformApi.orgs({}),
  });
  return (data?.items ?? []).map((o) => ({
    value: o.id,
    label: `${o.name} (${o.owner?.email ?? o.slug})`,
  }));
}

export function PlansScreen() {
  const query = useQuery({ queryKey: ['plans'], queryFn: billingApi.plans });
  return (
    <>
      <PageHeader
        title="Plans"
        description="Edits reach free workspaces at once. Paid workspaces keep what they bought until they renew, or until you assign the plan again. An empty limit means unlimited."
      />
      <QueryBoundary query={query}>
        {query.data && (
          <div className="space-y-4">
            <Assign plans={query.data} />
            {query.data.map((plan) => (
              <PlanForm key={plan.id} plan={plan} />
            ))}
            <PlanForm />
          </div>
        )}
      </QueryBoundary>
    </>
  );
}
