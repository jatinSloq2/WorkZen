import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { MessageForm } from '@/components/forms/apply-form';
import { Faq } from '@/components/sections/endmatter';

export const metadata = seo(
  'Book a demo',
  'See Workhuddle with your own workflow in mind. Ask for a time that suits you.',
  '/demo',
);

const hero = (
  <header className="wrap grid items-start gap-12 pt-16 lg:grid-cols-2">
    <div>
      <h1 className="display rise text-[clamp(2.8rem,6vw,5.5rem)] leading-[0.95]">
        See it with <span className="mark">your work.</span>
      </h1>
      <p className="mt-5 text-xl leading-9 opacity-80">
        Bring one real example. A useful demo is a working conversation, not a slide show.
      </p>
      <ol className="mt-10 border-l-4 border-(--primary) pl-6">
        {[
          [
            'Before',
            'Choose a project or process that is causing trouble and note who is involved.',
          ],
          ['Your current way', 'Tell us how work is requested, assigned and followed today.'],
          [
            'In the product',
            'We walk through your example: project, owners, stages, blockers and workload.',
          ],
          ['Your questions', 'Ask about roles, import, export, security and rolling it out.'],
          ['After', 'Decide whether a small trial makes sense. There is no obligation.'],
        ].map(([when, text]) => (
          <li key={when} className="pb-6">
            <h2 className="display text-2xl">{when}</h2>
            <p className="mt-1 leading-7 opacity-80">{text}</p>
          </li>
        ))}
      </ol>
    </div>
    <MessageForm kind="Meeting" />
  </header>
);

export default function Page() {
  return (
    <Shell
      hero={hero}
      eyebrow="Book a demo"
      title="Book a demo"
      intro="See Workhuddle with your own workflow in mind. Ask for a time that suits you."
    >
      <Faq
        items={[
          ['Who should attend?', 'Someone who plans the work and someone who does it.'],
          [
            'What should we prepare?',
            'One project, its current list of tasks and the question you struggle to answer.',
          ],
          ['Do we need an account first?', 'No. You can ask for a meeting before creating one.'],
          [
            'Is pricing covered?',
            'Prices are not published yet. Ask us what applies to your team.',
          ],
        ]}
      />
    </Shell>
  );
}
