'use client';

import { MAX_SKILLS } from '@work/shared';
import { X } from 'lucide-react';
import { useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** Type a skill and press Enter or comma to add it. Backspace on an empty box removes the last one. */
export function SkillsInput({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (skills: string[]) => void;
  error?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState('');

  function add(raw: string) {
    const name = raw.trim();
    if (!name) return;
    if (value.some((s) => s.toLowerCase() === name.toLowerCase()) || value.length >= MAX_SKILLS) {
      setDraft('');
      return;
    }
    onChange([...value, name]);
    setDraft('');
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Skills</Label>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Current skills">
          {value.map((s) => (
            <li key={s}>
              <Badge tone="neutral" className="gap-1.5 py-1 pl-2 pr-1 text-xs">
                {s}
                <button
                  type="button"
                  aria-label={`Remove ${s}`}
                  onClick={() => onChange(value.filter((x) => x !== s))}
                  className="grid size-4 place-items-center rounded-button hover:bg-border"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <Input
        id={id}
        value={draft}
        maxLength={40}
        placeholder={
          value.length >= MAX_SKILLS ? 'Skill limit reached' : 'Type a skill, press Enter'
        }
        disabled={value.length >= MAX_SKILLS}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          const v = e.target.value;
          if (v.includes(',')) {
            v.split(',').forEach(add);
          } else {
            setDraft(v);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(draft);
          } else if (e.key === 'Backspace' && draft === '' && value.length > 0) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => add(draft)}
      />
      <p className="text-[13px] text-muted-foreground">Up to {MAX_SKILLS} skills.</p>
      {error && <p className="text-[13px] text-danger">{error}</p>}
    </div>
  );
}
