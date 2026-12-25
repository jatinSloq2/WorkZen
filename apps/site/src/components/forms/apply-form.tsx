'use client';

import { useState, type FormEvent } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { openings } from '@/content/company';

const roles = [...openings.map((o) => o.title), 'Open application'];

/** Sends an application or meeting request through the contact endpoint. */
export function MessageForm({ kind }: { kind: 'Careers' | 'Meeting' }) {
  const job = kind === 'Careers';
  const [role, setRole] = useState(roles[0]!);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const message = job
      ? `Role: ${role}\nProfile: ${data.profile}\n\n${data.note}`
      : `Preferred time: ${data.time}\n\n${data.note}`;
    setBusy(true);
    setStatus('Sending…');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: data.name,
          email: data.email,
          website: data.website,
          topic: kind,
          message,
        }),
      });
      if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error);
      form.reset();
      setStatus(job ? 'Application received.' : 'Request received. We will reply by email.');
    } catch (error) {
      setStatus((error instanceof Error && error.message) || 'It was not sent. Try again.');
    }
    setBusy(false);
  }

  return (
    <form
      onSubmit={send}
      className="panel grid w-full gap-5 p-6! shadow-(--shadow-neo) md:grid-cols-2 md:p-8!"
    >
      <div>
        <Label htmlFor={`${kind}-name`}>Name</Label>
        <Input
          id={`${kind}-name`}
          name="name"
          required
          maxLength={100}
          autoComplete="name"
          className="mt-1"
        />
      </div>
      <div>
        <Label htmlFor={`${kind}-email`}>Email</Label>
        <Input
          id={`${kind}-email`}
          name="email"
          type="email"
          required
          maxLength={200}
          autoComplete="email"
          className="mt-1"
        />
      </div>
      {job ? (
        <>
          <div>
            <Label htmlFor="apply-role">Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger id="apply-role" className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="apply-profile">Profile or CV link</Label>
            <Input
              id="apply-profile"
              name="profile"
              type="url"
              required
              maxLength={300}
              placeholder="https://"
              className="mt-1"
            />
          </div>
        </>
      ) : (
        <div className="md:col-span-2">
          <Label htmlFor="meet-time">Days and times that suit you, with time zone</Label>
          <Input id="meet-time" name="time" required maxLength={200} className="mt-1" />
        </div>
      )}
      <div className="md:col-span-2">
        <Label htmlFor={`${kind}-note`}>
          {job ? 'What would you like to build?' : 'What should we cover?'}
        </Label>
        <Textarea
          id={`${kind}-note`}
          name="note"
          required
          minLength={10}
          maxLength={3000}
          rows={6}
          className="mt-1"
        />
      </div>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <div className="flex flex-wrap items-center gap-4 md:col-span-2">
        <button className="btn btn-primary cursor-pointer" disabled={busy}>
          {job ? 'Send application' : 'Request a meeting'}
        </button>
        <p role="status">{status}</p>
      </div>
      <p className="text-sm opacity-70 md:col-span-2">
        We use these details only to {job ? 'consider your application' : 'arrange the meeting'}.
      </p>
    </form>
  );
}
