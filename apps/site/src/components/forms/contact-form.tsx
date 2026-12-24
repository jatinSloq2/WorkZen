'use client';

import type { FormEvent } from 'react';

const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
const field =
  'mt-1 w-full rounded-(--radius-control) border-2 border-(--line) bg-(--background) p-3';

export function ContactForm() {
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body = `${d.get('message')}\n\n${d.get('name')}\n${d.get('email')}`;
    window.location.href = `mailto:${email}?subject=${encodeURIComponent('Workzen inquiry')}&body=${encodeURIComponent(body)}`;
  };
  if (!email) return <p className="panel">The contact address is not set up yet.</p>;
  return (
    <form onSubmit={send} className="panel max-w-xl space-y-4 p-6! shadow-(--shadow-neo)">
      <label className="block">
        Name
        <input name="name" required autoComplete="name" className={field} />
      </label>
      <label className="block">
        Email
        <input name="email" type="email" required autoComplete="email" className={field} />
      </label>
      <label className="block">
        Message
        <textarea name="message" required rows={5} className={field} />
      </label>
      <button className="btn btn-primary">Open email</button>
      <p className="text-sm opacity-70">
        This opens your email app. The website does not store your message.
      </p>
    </form>
  );
}
