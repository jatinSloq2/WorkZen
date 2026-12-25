'use client';

import {
  MAX_CUSTOM_FILTERS,
  customFilter,
  type CustomFieldDto,
  type CustomFieldType,
} from '@work/shared';
import { Columns3, Filter, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SelectField } from '@/components/ui/select';
import { TextField } from '@/components/text-field';

/** One active filter. `value` is what goes after "<fieldId>:" in the cf query parameter. */
export type FieldFilter = { fieldId: string; value: string; text: string };

export const toQuery = (filters: FieldFilter[]) =>
  filters.length ? filters.map((f) => customFilter(f.fieldId, f.value)) : undefined;

const RANGE_TYPES: CustomFieldType[] = ['number', 'date'];

/** Choose a field and a value, add it as a chip. At most MAX_CUSTOM_FILTERS at once. */
export function FieldFilters({
  fields,
  filters,
  onChange,
}: {
  fields: CustomFieldDto[];
  filters: FieldFilter[];
  onChange: (filters: FieldFilter[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [fieldId, setFieldId] = useState('');
  const [op, setOp] = useState('eq');
  const [value, setValue] = useState('');
  const field = fields.find((f) => f.id === fieldId);
  if (fields.length === 0) return null;

  function add() {
    if (!field || value === '') return;
    let raw = value;
    let text = value;
    if (field.type === 'single_select' || field.type === 'multi_select') {
      text = field.options.find((o) => o.id === value)?.label ?? value;
    } else if (field.type === 'checkbox') {
      text = value === 'true' ? 'Yes' : 'No';
    } else if (RANGE_TYPES.includes(field.type)) {
      raw = `${op}:${value}`;
      text = `${op === 'gte' ? '≥' : op === 'lte' ? '≤' : '='} ${value}`;
    } else if (field.type === 'person' && value === 'none') {
      text = 'No one';
    }
    onChange([...filters, { fieldId: field.id, value: raw, text: `${field.name}: ${text}` }]);
    setFieldId('');
    setValue('');
    setOpen(false);
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="secondary" disabled={filters.length >= MAX_CUSTOM_FILTERS}>
            <Filter className="size-4" aria-hidden /> Field filter
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="cf-filter-field">Field</Label>
            <SelectField
              id="cf-filter-field"
              value={fieldId}
              onValueChange={(v) => {
                setFieldId(v);
                setValue('');
                setOp('eq');
              }}
              placeholder="Choose a field"
              options={fields.map((f) => ({ value: f.id, label: f.name }))}
            />
          </div>
          {field && (
            <FilterValue field={field} op={op} setOp={setOp} value={value} setValue={setValue} />
          )}
          <Button className="w-full" onClick={add} disabled={!field || value === ''}>
            Add filter
          </Button>
        </PopoverContent>
      </Popover>
      {filters.map((f, i) => (
        <span
          key={`${f.fieldId}-${i}`}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-1 text-[13px]"
        >
          {f.text}
          <button
            type="button"
            aria-label={`Remove filter ${f.text}`}
            className="rounded-full p-0.5 hover:bg-background"
            onClick={() => onChange(filters.filter((_, j) => j !== i))}
          >
            <X className="size-3" aria-hidden />
          </button>
        </span>
      ))}
    </>
  );
}

function FilterValue({
  field,
  op,
  setOp,
  value,
  setValue,
}: {
  field: CustomFieldDto;
  op: string;
  setOp: (v: string) => void;
  value: string;
  setValue: (v: string) => void;
}) {
  switch (field.type) {
    case 'single_select':
    case 'multi_select':
      return (
        <SelectField
          aria-label="Option"
          value={value}
          onValueChange={setValue}
          placeholder="Choose an option"
          options={field.options.map((o) => ({ value: o.id, label: o.label }))}
        />
      );
    case 'checkbox':
      return (
        <SelectField
          aria-label="Checked"
          value={value}
          onValueChange={setValue}
          placeholder="Choose"
          options={[
            { value: 'true', label: 'Checked' },
            { value: 'false', label: 'Not checked' },
          ]}
        />
      );
    case 'person':
      return (
        <p className="text-[13px] text-muted-foreground">
          Filtering by person is limited to “no one” in the list.{' '}
          <Button
            variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline"
            onClick={() => setValue('none')}
          >
            Use “no one”
          </Button>
        </p>
      );
    case 'number':
    case 'date':
      return (
        <div className="space-y-2">
          <SelectField
            aria-label="Comparison"
            value={op}
            onValueChange={setOp}
            options={[
              { value: 'eq', label: 'Is' },
              { value: 'gte', label: 'On or after / at least' },
              { value: 'lte', label: 'On or before / at most' },
            ]}
          />
          {field.type === 'date' ? (
            <DatePicker value={value} onChange={setValue} />
          ) : (
            <TextField
              label="Value"
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </div>
      );
    default:
      return (
        <TextField label="Contains" value={value} onChange={(e) => setValue(e.target.value)} />
      );
  }
}

/** Which custom fields show as columns. Remembered per browser; works without storage. */
export function useVisibleFieldColumns(orgId: string) {
  const key = `custom-field-columns:${orgId}`;
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) setIds(parsed.filter((x): x is string => typeof x === 'string'));
    } catch {
      /* storage unavailable: start with none */
    }
  }, [key]);
  function set(next: string[]) {
    setIds(next);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return [ids, set] as const;
}

export function ColumnsPicker({
  fields,
  value,
  onChange,
}: {
  fields: CustomFieldDto[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  if (fields.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="secondary">
          <Columns3 className="size-4" aria-hidden /> Fields
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 space-y-2">
        <p className="text-[13px] font-semibold">Show as columns</p>
        {fields.map((f) => (
          <label key={f.id} className="flex items-center gap-2 text-[13px]">
            <Checkbox
              checked={value.includes(f.id)}
              onCheckedChange={(v) =>
                onChange(v === true ? [...value, f.id] : value.filter((x) => x !== f.id))
              }
            />
            {f.name}
          </label>
        ))}
      </PopoverContent>
    </Popover>
  );
}
