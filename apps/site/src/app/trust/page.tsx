import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import Link from 'next/link';

export const metadata = seo(
  'Trust center',
  'Short answers on how Workhuddle handles security, privacy and your data.',
  '/trust',
);

const hero = (
  <header className="wrap pt-16 text-center [&>p]:mx-auto">
    <h1 className="display rise text-[clamp(2.8rem,7vw,6rem)] leading-[0.95]">
      Trust, <span className="mark">in plain words.</span>
    </h1>
    <p className="mt-5 max-w-2xl text-xl leading-9 opacity-80">
      Short answers on how Workhuddle handles security, privacy and your data.
    </p>
  </header>
);

export default function Page() {
  return (
    <Shell
      hero={hero}
      eyebrow="Trust center"
      title="Trust center"
      intro="Short answers on how Workhuddle handles security, privacy and your data."
    >
      <Section eyebrow="ANSWERS" title="What people ask first.">
        <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {[
            ['Passwords', 'Stored as Argon2 hashes, not as readable text.', '/security'],
            ['Second factor', 'Authenticator app codes with recovery codes.', '/security'],
            ['Sessions', 'The sign-in cookie cannot be read by page scripts.', '/cookies'],
            ['Access', 'Roles and permissions limit what members can see and do.', '/security'],
            ['Your information', 'What is collected, why, and your choices.', '/privacy'],
            ['Deleted issues', 'Recoverable from the trash for 30 days.', '/privacy'],
            ['Taking data out', 'Export issues or workspace data from the app.', '/integrations'],
            ['Fair use', 'What is not allowed and how we respond.', '/acceptable-use'],
            ['Accessibility', 'What we build for and how to report a barrier.', '/accessibility'],
          ].map(([title, text, href]) => (
            <li key={title} data-reveal>
              <Link
                href={href!}
                className="lift block h-full rounded-3xl border-2 border-(--line) bg-(--surface) p-7"
              >
                <h3 className="display text-2xl">{title}</h3>
                <p className="mt-3 leading-7 opacity-80">{text}</p>
                <span className="mt-6 block font-bold text-(--primary-text)">Read more →</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <Section eyebrow="HONESTLY" title="What we do not claim.">
        <p className="max-w-3xl text-lg leading-8 opacity-85">
          We do not publish a security certification, an audit report or an uptime commitment. If
          your organisation needs one, ask us before you rely on the service, so you can decide with
          the facts.
        </p>
        <Link href="/contact" className="btn mt-6">
          Ask a question
        </Link>
      </Section>
    </Shell>
  );
}
