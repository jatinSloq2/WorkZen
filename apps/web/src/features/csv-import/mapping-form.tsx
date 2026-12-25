'use client';

import {
  IMPORT_DATE_FORMATS,
  IMPORT_DATE_FORMAT_LABELS,
  IMPORT_ESTIMATE_UNITS,
  IMPORT_FIELD_LABELS,
  IMPORT_LABEL_SEPARATORS,
  IMPORT_LABEL_SEPARATOR_LABELS,
  IMPORT_PRESETS,
  IMPORT_PRESET_IDS,
  type ImportJobDto,
  type ImportPresetId,
} from '@work/shared';
import { Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { SINGLE_FIELDS, type FormState, type SingleField } from './form';

const NONE = '';

function Check({
  checked,
  onChange,
  disabled,
  children,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
                className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onCheckedChange={(v) => onChange(v === true)}
      />
      <label htmlFor={id} className="text-[13px]">
        {children}
        {hint && <span className="block text-xs text-subtle">{hint}</span>}
      </label>
    </div>
  );
}

/** Columns to choose from, a sample of what each holds, and the options that read the values. */
export function MappingForm({
  job,
  form,
  onChange,
  onPreset,
  presetBusy,
  disabled,
}: {
  job: ImportJobDto;
  form: FormState;
  onChange: (next: FormState) => void;
  onPreset: (preset: ImportPresetId) => void;
  presetBusy: boolean;
  disabled: boolean;
}) {
  const [preset, setPreset] = useState<ImportPresetId>(IMPORT_PRESET_IDS[0]!);
  const columnOptions = [
    { value: NONE, label: 'Not mapped (ignored)' },
    ...job.headers.map((h, i) => ({ value: String(i), label: `${h || '(no header)'} · column ${i + 1}` })),
  ];
  const sample = (col: string) =>
    col === ''
      ? ''
      : job.sampleRows
          .slice(0, 3)
          .map((r) => r[Number(col)] ?? '')
          .filter((v) => v !== '')
          .map((v) => (v.length > 30 ? `${v.slice(0, 29)}…` : v))
          .join(' · ');

  const setColumn = (f: SingleField, value: string) =>
    onChange({ ...form, columns: { ...form.columns, [f]: value } });
  const opts = form.options;
  const setOption = <K extends keyof FormState['options']>(k: K, v: FormState['options'][K]) =>
    onChange({ ...form, options: { ...opts, [k]: v } });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3 rounded-card border border-border p-3">
        <div className="space-y-1.5">
          <Label htmlFor="preset">Start from a preset</Label>
          <SelectField
            id="preset"
            value={preset}
            onValueChange={(v) => setPreset(v as ImportPresetId)}
            options={IMPORT_PRESET_IDS.map((id) => ({ value: id, label: IMPORT_PRESETS[id].label }))}
            className="w-48"
            disabled={disabled}
          />
        </div>
        <Button variant="secondary" onClick={() => onPreset(preset)} loading={presetBusy} disabled={disabled}>
          Fill in the mapping
        </Button>
        <p className="min-w-0 flex-1 text-xs text-subtle">{IMPORT_PRESETS[preset].description}</p>
      </div>

      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="text-sm font-semibold">Map the columns</legend>
        <p className="text-xs text-subtle">The title is required. Columns you do not map are ignored.</p>
        <div className="divide-y divide-border rounded-card border border-border">
          {SINGLE_FIELDS.map((f) => {
            const value = form.columns[f] ?? '';
            return (
              <div key={f} className="grid gap-2 p-3 md:grid-cols-[14rem_18rem_1fr] md:items-center">
                <Label htmlFor={`map-${f}`}>
                  {IMPORT_FIELD_LABELS[f]}
                  {f === 'title' && <span className="text-danger"> *</span>}
                </Label>
                <SelectField
                  id={`map-${f}`}
                  value={value}
                  onValueChange={(v) => setColumn(f, v)}
                  options={columnOptions}
                />
                <p className="truncate text-xs text-subtle" aria-label={`Sample of ${IMPORT_FIELD_LABELS[f]}`}>
                  {sample(value)}
                </p>
              </div>
            );
          })}

          <div className="space-y-2 p-3">
            <p className="text-[13px] font-medium">{IMPORT_FIELD_LABELS.labels}</p>
            {form.labels.map((col, i) => (
              <div key={i} className="flex items-center gap-2">
                <SelectField
                  aria-label={`Label column ${i + 1}`}
                  value={col}
                  onValueChange={(v) =>
                    onChange({ ...form, labels: form.labels.map((c, j) => (j === i ? v : c)) })
                  }
                  options={columnOptions}
                  className="w-72"
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove label column ${i + 1}`}
                  onClick={() => onChange({ ...form, labels: form.labels.filter((_, j) => j !== i) })}
                >
                  <X className="size-4" aria-hidden />
                </Button>
                <span className="truncate text-xs text-subtle">{sample(col)}</span>
              </div>
            ))}
            <Button
              variant="ghost"
              size="sm"
              disabled={form.labels.length >= 10}
              onClick={() => onChange({ ...form, labels: [...form.labels, ''] })}
            >
              <Plus className="size-4" aria-hidden /> Add a label column
            </Button>
          </div>

          <div className="space-y-2 p-3">
            <p className="text-[13px] font-medium">Custom fields</p>
            {job.customFields.length === 0 && (
              <p className="text-xs text-subtle">This project has no custom fields.</p>
            )}
            {form.custom.map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <SelectField
                  aria-label={`Custom field ${i + 1}`}
                  value={c.name}
                  onValueChange={(v) =>
                    onChange({ ...form, custom: form.custom.map((x, j) => (j === i ? { ...x, name: v } : x)) })
                  }
                  options={[
                    { value: NONE, label: 'Choose a field' },
                    ...job.customFields.map((f) => ({
                      value: f.name,
                      label: `${f.name}${f.required ? ' (required)' : ''}`,
                    })),
                  ]}
                  className="w-56"
                />
                <SelectField
                  aria-label={`Column for custom field ${i + 1}`}
                  value={c.column}
                  onValueChange={(v) =>
                    onChange({ ...form, custom: form.custom.map((x, j) => (j === i ? { ...x, column: v } : x)) })
                  }
                  options={columnOptions}
                  className="w-72"
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove custom field ${i + 1}`}
                  onClick={() => onChange({ ...form, custom: form.custom.filter((_, j) => j !== i) })}
                >
                  <X className="size-4" aria-hidden />
                </Button>
              </div>
            ))}
            <Button
              variant="ghost"
              size="sm"
              disabled={job.customFields.length === 0 || form.custom.length >= 50}
              onClick={() => onChange({ ...form, custom: [...form.custom, { name: '', column: '' }] })}
            >
              <Plus className="size-4" aria-hidden /> Map a custom field
            </Button>
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-3" disabled={disabled}>
        <legend className="text-sm font-semibold">How to read the values</legend>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="opt-date">Date format</Label>
            <SelectField
              id="opt-date"
              value={opts.dateFormat}
              onValueChange={(v) => setOption('dateFormat', v as typeof opts.dateFormat)}
              options={IMPORT_DATE_FORMATS.map((f) => ({ value: f, label: IMPORT_DATE_FORMAT_LABELS[f] }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="opt-estimate">The estimate is in</Label>
            <SelectField
              id="opt-estimate"
              value={opts.estimateUnit}
              onValueChange={(v) => setOption('estimateUnit', v as typeof opts.estimateUnit)}
              options={IMPORT_ESTIMATE_UNITS.map((u) => ({ value: u, label: u[0]!.toUpperCase() + u.slice(1) }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="opt-sep">Labels in one cell are separated by</Label>
            <SelectField
              id="opt-sep"
              value={opts.labelSeparator}
              onValueChange={(v) => setOption('labelSeparator', v as typeof opts.labelSeparator)}
              options={IMPORT_LABEL_SEPARATORS.map((s) => ({ value: s, label: IMPORT_LABEL_SEPARATOR_LABELS[s] }))}
            />
          </div>
        </div>
        <Check
          checked={opts.createMissingLabels}
          onChange={(v) => setOption('createMissingLabels', v)}
          disabled={!job.canCreateLabels}
          hint={
            job.canCreateLabels
              ? 'Labels that do not exist yet would be created when you import. Checking the file creates nothing.'
              : 'You do not have permission to create labels, so unknown labels will be skipped.'
          }
        >
          Create labels that do not exist
        </Check>
        <Check
          checked={opts.existingParents}
          onChange={(v) => setOption('existingParents', v)}
          hint="Use when the parent column holds the key of an issue already in this workspace, such as WEB-12."
        >
          A parent may be an issue that already exists
        </Check>
      </fieldset>
    </div>
  );
}
