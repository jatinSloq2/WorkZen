import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import Link from 'next/link';
import { Swatches } from '@/components/sections/more-pages';
const rules: [string, string][] = [
  ['Name', 'Write Workhuddle with a capital W and no space.'],
  ['Icon', 'Keep clear space around it. Do not stretch, rotate or recolour it.'],
  ['Endorsement', 'Do not suggest that we sponsor or approve your work without written agreement.'],
];

export const metadata = seo(
  'Brand',
  'The Workhuddle name, icon and colours, with simple rules for using them.',
  '/brand',
);

export default function Page() {
  return (
    <Shell
      eyebrow="BRAND"
      title="Use our brand well."
      intro="The Workhuddle name, icon and colours, with simple rules for using them."
    >
      <Section eyebrow="ICON" title="Download.">
        <a href="/brand/workhuddle-icon.svg" download className="btn btn-primary">
          Download the icon (SVG)
        </a>
      </Section>
      <Section eyebrow="COLOURS" title="Click to copy.">
        <Swatches />
      </Section>
      <Section eyebrow="RULES" title="Three things.">
        <ul className="grid gap-5 md:grid-cols-3">
          {rules.map(([title, text]) => (
            <li key={title} data-reveal className="panel lift p-7!">
              <h3 className="display text-2xl">{title}</h3>
              <p className="mt-3 leading-7 opacity-80">{text}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Section eyebrow="PRESS" title="Writing about us?">
        <Link href="/contact" className="btn">
          Contact us
        </Link>
      </Section>
    </Shell>
  );
}
