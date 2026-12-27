'use client';

import type { CustomFieldDto, CustomFieldValue, IssueCustomValueDto } from '@work/shared';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { TextField } from '@/components/text-field';
import { PersonField } from '@/features/projects/person-field';
import { cn } from '@/lib/utils';

/**
 * What the form holds for one field. Numbers stay strings while typing; a person keeps its name
 * so it can be shown; null means "no value".
 */
export type FieldDraft = string | boolean | string[] | { id: string; name: string } | null;

/** The draft to start from, given a value already stored on the issue. */
export function draftOf(
  field: CustomFieldDto,
  stored: IssueCustomValueDto | undefined,
): FieldDraft {
  if (!stored) return field.type === 'checkbox' ? false : field.type === 'multi_select' ? [] : null;
  switch (field.type) {
    case 'number':
      return String(stored.value);
    case 'person':
      return { id: String(stored.value), name: stored.label };
    case 'multi_select':
      return Array.isArray(stored.value) ? stored.value : [];
    default:
      return stored.value as FieldDraft;
  }
}

/** True when the draft holds nothing (used for the required check and for "clear"). */
export function isEmptyDraft(d: FieldDraft): boolean {
  if (d === null) return true;
  if (typeof d === 'string') return d.trim() === '';
  if (Array.isArray(d)) return d.length === 0;
  return false;
}

/**
 * The value to send. null clears the field. An invalid number is sent as typed so the server
 * rejects it (NaN would turn into null in JSON and silently clear the value).
 */
export function valueOf(field: CustomFieldDto, d: FieldDraft): CustomFieldValue | null {
  if (field.type === 'checkbox') return d === true;
  if (isEmptyDraft(d)) return null;
  if (field.type === 'person') return (d as { id: string }).id;
  if (field.type === 'number') {
    const n = Number(d);
    return Number.isFinite(n) ? n : String(d);
  }
  return d as CustomFieldValue;
}

export function sameDraft(a: FieldDraft, b: FieldDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function FieldInput({
  field,
  value,
  onChange,
  error,
}: {
  field: CustomFieldDto;
  value: FieldDraft;
  onChange: (value: FieldDraft) => void;
  error?: string;
}) {
  const label = field.required ? field.name : `${field.name} (optional)`;
  const hint = field.description ?? undefined;
  const id = `cf-${field.id}`;

  switch (field.type) {
    case 'text':
    case 'link':
    case 'number':
      return (
        <TextField
          id={id}
          label={label}
          hint={hint}
          error={error}
          type={field.type === 'number' ? 'text' : field.type === 'link' ? 'url' : 'text'}
          inputMode={field.type === 'number' ? 'decimal' : undefined}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'date':
      return (
        <div className="space-y-1.5">
          <Label htmlFor={id}>{label}</Label>
          <DatePicker
            id={id}
            clearable
            invalid={!!error}
            value={typeof value === 'string' ? value : ''}
            onChange={(v) => onChange(v || null)}
          />
          {hint && !error && <p className="text-[13px] text-muted-foreground">{hint}</p>}
          {error && <p className="text-[13px] text-danger">{error}</p>}
        </div>
      );
    case 'checkbox':
      return (
        <label className="flex items-center gap-2 text-[13px]" htmlFor={id}>
          <input
            id={id}
            type="checkbox"
            className="size-4 rounded border-border"
            checked={value === true}
            onChange={(e) => onChange(e.target.checked)}
          />
          <span className="font-semibold">{field.name}</span>
        </label>
      );
    case 'person':
      return (
        <PersonField
          label={label}
          value={value && typeof value === 'object' && !Array.isArray(value) ? value : null}
          onChange={onChange}
          clearable={!field.required}
          error={error}
        />
      );
    case 'single_select':
      return (
        <div className="space-y-1.5">
          <Label htmlFor={id}>{label}</Label>
          <SelectField
            id={id}
            invalid={!!error}
            value={typeof value === 'string' ? value : ''}
            onValueChange={(v) => onChange(v || null)}
            placeholder="Choose…"
            options={[
              ...(field.required ? [] : [{ value: '', label: 'None' }]),
              ...field.options.map((o) => ({ value: o.id, label: o.label })),
            ]}
          />
          {hint && !error && <p className="text-[13px] text-muted-foreground">{hint}</p>}
          {error && <p className="text-[13px] text-danger">{error}</p>}
        </div>
      );
    case 'multi_select': {
      const chosen = Array.isArray(value) ? value : [];
      return (
        <div className="space-y-1.5">
          <Label>{label}</Label>
          <div className="flex flex-wrap gap-1.5">
            {field.options.map((o) => {
              const on = chosen.includes(o.id);
              return (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    onChange(on ? chosen.filter((x) => x !== o.id) : [...chosen, o.id])
                  }
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[13px] transition-colors',
                    on
                      ? 'border-primary bg-primary/10 font-semibold'
                      : 'border-border text-muted-foreground hover:bg-muted',
                  )}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          {hint && !error && <p className="text-[13px] text-muted-foreground">{hint}</p>}
          {error && <p className="text-[13px] text-danger">{error}</p>}
        </div>
      );
    }
  }
}
