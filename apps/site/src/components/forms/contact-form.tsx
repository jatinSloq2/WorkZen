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

const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
// Keep these rules in step with app/api/contact/route.ts.
const topics = ['Sales', 'Support', 'Security', 'Feedback'];

type Errors = Partial<Record<'name' | 'email' | 'message', string>>;

function validate(data: Record<string, FormDataEntryValue>): Errors {
  const text = (key: string) => String(data[key] ?? '').trim();
  const errors: Errors = {};
  if (!text('name')) errors.name = 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text('email')))
    errors.email = 'Enter a valid email address.';
  if (text('message').length < 10) errors.message = 'Write at least 10 characters.';
  return errors;
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} className="mt-1 text-sm font-semibold text-red-500">
      {message}
    </p>
  ) : null;
}

export function ContactForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [topic, setTopic] = useState(topics[0]!);

  const invalid = (key: keyof Errors) => ({
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `contact-${key}-error` : undefined,
  });

  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data: Record<string, FormDataEntryValue> = {
      ...Object.fromEntries(new FormData(form)),
      topic,
    };
    const found = validate(data);
    setErrors(found);
    setError('');
    const first = Object.keys(found)[0];
    if (first) {
      form.querySelector<HTMLElement>(`#contact-${first}`)?.focus();
      return;
    }
    setState('sending');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error);
      form.reset();
      setTopic(topics[0]!);
      setState('sent');
    } catch (err) {
      setError((err instanceof Error && err.message) || 'The message was not saved. Try again.');
      setState('idle');
    }
  };

  return (
    <form
      noValidate
      onSubmit={send}
      className="panel grid w-full gap-5 p-6! shadow-(--shadow-neo) md:grid-cols-2 md:p-8! [&>*:nth-child(n+5)]:md:col-span-2"
    >
      <div>
        <Label htmlFor="contact-name">Name</Label>
        <Input
          id="contact-name"
          name="name"
          required
          maxLength={100}
          autoComplete="name"
          className="mt-1"
          {...invalid('name')}
        />
        <FieldError id="contact-name-error" message={errors.name} />
      </div>
      <div>
        <Label htmlFor="contact-email">Work email</Label>
        <Input
          id="contact-email"
          name="email"
          type="email"
          required
          maxLength={200}
          autoComplete="email"
          className="mt-1"
          {...invalid('email')}
        />
        <FieldError id="contact-email-error" message={errors.email} />
      </div>
      <div>
        <Label htmlFor="contact-company">Company (optional)</Label>
        <Input
          id="contact-company"
          name="company"
          maxLength={100}
          autoComplete="organization"
          className="mt-1"
        />
      </div>
      <div>
        <Label htmlFor="contact-topic">Topic</Label>
        <Select value={topic} onValueChange={setTopic}>
          <SelectTrigger id="contact-topic" className="mt-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {topics.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div>
        <Label htmlFor="contact-message">Message</Label>
        <Textarea
          id="contact-message"
          name="message"
          required
          minLength={10}
          maxLength={4000}
          rows={5}
          className="mt-1"
          {...invalid('message')}
        />
        <FieldError id="contact-message-error" message={errors.message} />
      </div>
      {/* Bot trap: left as a plain hidden input on purpose. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <button className="btn btn-primary" disabled={state === 'sending'}>
        {state === 'sending' ? 'Sending…' : 'Send message'}
      </button>
      <p role="status">{state === 'sent' && 'Message received. We will reply by email.'}</p>
      {error && (
        <p role="alert" className="font-semibold">
          {error}{' '}
          {email && (
            <a className="underline" href={`mailto:${email}`}>
              Email us instead
            </a>
          )}
        </p>
      )}
      <p className="text-sm opacity-70">We use these details only to answer you.</p>
    </form>
  );
}
