'use client';

import {
  updateEmployeeProfileSchema,
  type PersonDetailDto,
  type UpdateEmployeeProfileInput,
} from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { useDepartments, useRefreshTeams } from '@/features/teams/hooks';
import { MemberPicker } from '@/features/teams/member-picker';
import { ApiError } from '@/lib/api-client';
import { peopleApi } from './api';
import { SkillsInput } from './skills-input';

type Errors = Partial<
  Record<'designation' | 'skills' | 'departmentId' | 'reportingManagerId', string>
>;

/** People edit their own designation and skills. Owners and admins also set department and reporting manager. */
export function EditProfileDialog({
  open,
  onOpenChange,
  person,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  person: PersonDetailDto;
}) {
  const { organization } = useOrg();
  const refresh = useRefreshTeams(organization.id);
  const departments = useDepartments(organization.id);
  const full = person.access.editProfile === 'full';

  const [designation, setDesignation] = useState(person.designation ?? '');
  const [skills, setSkills] = useState(person.skills);
  const [departmentId, setDepartmentId] = useState(person.department?.id ?? '');
  const [manager, setManager] = useState<{ id: string; name: string } | null>(
    person.reportingManager,
  );
  const [changingManager, setChangingManager] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const body = {
      designation,
      skills,
      ...(full
        ? { departmentId: departmentId || null, reportingManagerId: manager?.id ?? null }
        : {}),
    };
    const parsed = updateEmployeeProfileSchema.safeParse(body);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues)
        next[String(issue.path[0]) as keyof Errors] ??= issue.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      await peopleApi.update(organization.id, person.id, parsed.data as UpdateEmployeeProfileInput);
      toast.success('Profile saved');
      refresh();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Errors = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) next[k as keyof Errors] = v[0];
        setErrors(next);
      } else {
        setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription>
            {full
              ? `What ${person.name} does and who they report to.`
              : 'Your job title and skills. An owner or admin sets your department and reporting manager.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Designation"
            hint="For example Frontend developer."
            value={designation}
            onChange={(e) => setDesignation(e.target.value)}
            error={errors.designation}
            autoFocus
          />
          <SkillsInput value={skills} onChange={setSkills} error={errors.skills} />

          {full && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="profile-department">Department</Label>
                <Select
                  id="profile-department"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                >
                  <option value="">No department</option>
                  {departments.data?.items.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
                {errors.departmentId && (
                  <p className="text-[13px] text-danger">{errors.departmentId}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Reports to</Label>
                {!changingManager ? (
                  <div className="flex items-center justify-between gap-3 rounded-input border border-border px-3 py-2 text-[13px]">
                    <span className={manager ? 'font-semibold' : 'text-muted-foreground'}>
                      {manager?.name ?? 'No one'}
                    </span>
                    <span className="flex gap-1">
                      {manager && (
                        <Button variant="ghost" size="sm" onClick={() => setManager(null)}>
                          Clear
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => setChangingManager(true)}>
                        Change
                      </Button>
                    </span>
                  </div>
                ) : (
                  <MemberPicker
                    label="Search for a manager"
                    value={manager?.id ?? null}
                    excludeIds={[person.id]}
                    onChange={(m) => {
                      setManager({ id: m.id, name: m.name });
                      setChangingManager(false);
                    }}
                  />
                )}
                {errors.reportingManagerId && (
                  <p className="text-[13px] text-danger">{errors.reportingManagerId}</p>
                )}
              </div>
            </>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Save profile
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
