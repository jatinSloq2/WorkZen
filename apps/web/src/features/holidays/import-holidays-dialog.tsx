'use client';

import { MAX_HOLIDAY_IMPORT, importHolidaysSchema, type HolidayForm } from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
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
import { Textarea } from '@/components/ui/textarea';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { holidaysApi } from './api';

/** One holiday per line: `2027-01-26, Republic Day`, or add `, half` for a half day. */
export function parseHolidayLines(text: string): { rows: HolidayForm[]; problems: string[] } {
  const rows: HolidayForm[] = [];
  const problems: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const parts = line.split(',').map((p) => p.trim());
    const [date, name, flag] = parts;
    if (parts.length < 2 || !date || !name) {
      problems.push(`Line ${i + 1}: use “date, name”, for example 2027-01-26, Republic Day`);
      return;
    }
    if (flag !== undefined && flag.toLowerCase() !== 'half') {
      problems.push(`Line ${i + 1}: the third part can only be “half”`);
      return;
    }
    rows.push({ date, name, halfDay: flag !== undefined });
  });
  return { rows, problems };
}

export function ImportHolidaysDialog({
  open,
  onOpenChange,
  calendarId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  calendarId: string;
  onSaved: () => void;
}) {
  const { organization } = useOrg();
  const [text, setText] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(undefined);
    const { rows, problems: lineProblems } = parseHolidayLines(text);
    if (lineProblems.length > 0) {
      setProblems(lineProblems);
      return;
    }
    const parsed = importHolidaysSchema.safeParse({ holidays: rows });
    if (!parsed.success) {
      setProblems(parsed.error.issues.map((i) => i.message));
      return;
    }
    setProblems([]);
    setPending(true);
    try {
      const result = await holidaysApi.import(organization.id, calendarId, parsed.data);
      toast.success(`${result.created} added, ${result.updated} updated`);
      onSaved();
      setText('');
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Import holidays</DialogTitle>
          <DialogDescription>
            Paste a list, one holiday per line. A date that is already in the calendar is updated,
            so importing twice is safe. Up to {MAX_HOLIDAY_IMPORT} lines.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <div className="space-y-1.5">
            <Label htmlFor="holiday-import">Holidays</Label>
            <Textarea
              id="holiday-import"
              rows={8}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                '2027-01-26, Republic Day\n2027-08-15, Independence Day\n2027-12-24, Christmas Eve, half'
              }
              aria-invalid={problems.length > 0 ? true : undefined}
              aria-describedby={problems.length > 0 ? 'holiday-import-problems' : undefined}
              className="font-mono text-[13px]"
            />
            {problems.length > 0 && (
              <ul id="holiday-import-problems" className="space-y-1 text-[13px] text-danger">
                {problems.slice(0, 8).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {problems.length > 8 && <li>…and {problems.length - 8} more</li>}
              </ul>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || text.trim() === ''}>
              {pending ? 'Importing…' : 'Import'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
