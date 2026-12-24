'use client';

import { useState, type FormEvent } from 'react';

const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
const field =
  'mt-1 w-full rounded-(--radius-control) border-2 border-(--line) bg-(--background) p-3';
const topics = ['Sales', 'Support', 'Security', 'Feedback'];

export function ContactForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setState('sending');
    setError('');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error);
      form.reset();
      setState('sent');
    } catch (err) {
      setError((err instanceof Error && err.message) || 'The message was not saved. Try again.');
      setState('idle');
    }
  };

  return (
    <form onSubmit={send} className="panel max-w-xl space-y-4 p-6! shadow-(--shadow-neo)">
      <label className="block">
        Name
        <input name="name" required maxLength={100} autoComplete="name" className={field} />
      </label>
      <label className="block">
        Work email
        <input
          name="email"
          type="email"
          required
          maxLength={200}
          autoComplete="email"
          className={field}
        />
      </label>
      <label className="block">
        Company (optional)
        <input name="company" maxLength={100} autoComplete="organization" className={field} />
      </label>
      <label className="block">
        Topic
        <select name="topic" className={field}>
          {topics.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label className="block">
        Message
        <textarea
          name="message"
          required
          minLength={10}
          maxLength={4000}
          rows={5}
          className={field}
        />
      </label>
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
