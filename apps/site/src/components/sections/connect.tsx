'use client';

import { useState } from 'react';
import { calLink, channels, hours } from '@/content/company';
import { ContactForm } from '@/components/forms/contact-form';
import { MessageForm } from '@/components/forms/apply-form';

/** Contact directory on the left, a wide message or meeting panel on the right. */
export function Connect() {
  const [tab, setTab] = useState<'write' | 'meet'>('write');
  const [load, setLoad] = useState(false);
  const [copied, setCopied] = useState('');
  return (
    <div className="wrap grid items-start gap-12 pt-14 lg:grid-cols-[2fr_3fr] lg:pt-20">
      <div>
        <h1 className="display rise text-[clamp(2.8rem,6vw,5rem)] leading-none">
          Talk to <span className="mark">a person.</span>
        </h1>
        <p className="mt-5 text-lg leading-8 opacity-80">
          Tell us what your team is trying to do. Write, call or ask for a meeting.
        </p>
        <dl className="mt-8 border-b-2 border-(--line)">
          {channels.map((c, i) => (
            <div
              key={c.label}
              className="rise grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 border-t-2 border-(--line) py-4"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <dt className="font-mono text-sm text-(--accent)">{c.label}</dt>
              <dd className="min-w-0 font-bold break-words">
                {c.placeholder ? (
                  <span>{c.value}</span>
                ) : (
                  <a href={c.href} className="hover:text-(--primary-text)">
                    {c.value}
                  </a>
                )}
                <span className="block text-sm font-normal opacity-60">
                  {c.placeholder ? 'Sample, to be replaced' : c.note}
                </span>
              </dd>
              {!c.placeholder && (
                <button
                  type="button"
                  className="btn cursor-pointer"
                  aria-label={`Copy ${c.label}`}
                  onClick={() =>
                    navigator.clipboard.writeText(c.value!).then(
                      () => setCopied(c.label),
                      () => {},
                    )
                  }
                >
                  {copied === c.label ? '✓' : 'Copy'}
                </button>
              )}
            </div>
          ))}
        </dl>
        {hours && <p className="mt-4 font-mono text-sm">Support hours: {hours}</p>}
      </div>
      <div className="min-w-0">
        <div className="mb-4 grid grid-cols-2 gap-3">
          {(
            [
              ['write', 'Send a message'],
              ['meet', 'Book a meeting'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={`btn cursor-pointer ${tab === id ? 'btn-primary' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div key={tab} className="rise">
          {tab === 'write' ? (
            <ContactForm />
          ) : !calLink ? (
            <MessageForm kind="Meeting" />
          ) : load ? (
            <iframe
              title="Book a meeting with Workhuddle"
              src={`https://cal.com/${calLink}?embed=true`}
              className="h-[42rem] w-full rounded-2xl border-2 border-(--line) bg-white"
            />
          ) : (
            <div className="panel p-10! text-center">
              <h2 className="display text-3xl">Pick a time that suits you</h2>
              <p className="mx-auto mt-3 max-w-md opacity-80">
                The calendar is provided by Cal.com and loads when you ask for it.
              </p>
              <button
                type="button"
                className="btn btn-primary mt-6 cursor-pointer"
                onClick={() => setLoad(true)}
              >
                Show calendar
              </button>
              <a
                href={`https://cal.com/${calLink}`}
                target="_blank"
                rel="noreferrer"
                className="btn mt-6 ml-3"
              >
                Open in a new tab
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
