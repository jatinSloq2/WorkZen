import { Ribbon, Statement } from '@/components/sections/statement';
import { Workflow } from '@/components/sections/workflow';
import { statements } from '@/content/statements';
import { Start } from '@/components/sections/start';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/sections/page-kit';
import { UseCases, Related, Faq, Cta } from '@/components/sections/endmatter';
import { Section } from '@/components/sections/section';
import { SolutionHero } from '@/components/sections/solution-hero';
import { Story, Shift } from '@/components/sections/story';
import { ToolTabs } from '@/components/sections/team-tools';
import { features, solutions, searchTitles } from '@/content/routes';
import { solutionPages } from '@/content/solutions';
import { solutionDetail } from '@/content/solution-details';
import { seo, jsonLd, site } from '@/lib/seo/meta';

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(solutions).map((slug) => ({ slug }));

type Props = { params: Promise<{ slug: string }> };
type Slug = keyof typeof solutions;

export async function generateMetadata({ params }: Props) {
  const slug = (await params).slug as Slug;
  return seo(
    searchTitles[slug]!,
    `${solutionPages[slug]!.headline} ${solutionPages[slug]!.problem}`,
    `/solutions/${slug}`,
  );
}

export default async function Page({ params }: Props) {
  const slug = (await params).slug as Slug;
  const page = solutionPages[slug];
  if (!page) notFound();
  const info = solutionDetail(slug);
  const name = solutions[slug]!;
  return (
    <Shell
      eyebrow="SOLUTION"
      title={page.headline}
      intro={page.problem}
      hero={
        <SolutionHero
          start={info.start}
          name={name}
          title={page.headline}
          intro={info.intro[0]!}
          steps={info.chapters.map((c) => c.title)}
        />
      }
    >
      <div id="more" className="scroll-mt-24" />
      <Ribbon items={[...page.uses, ...page.related.map((id) => features[id]!)]} />
      <Statement text={statements[slug]!} />
      <Section eyebrow="THE CHALLENGE" title={page.problem}>
        <div className="grid gap-8 md:grid-cols-2">
          {info.intro.map((t) => (
            <p key={t} className="text-xl leading-9 opacity-85">
              {t}
            </p>
          ))}
        </div>
      </Section>
      <Section eyebrow="HOW IT WORKS" title={`A working flow for ${name.toLowerCase()}.`}>
        <Story chapters={info.chapters} />
      </Section>
      <Section eyebrow="TRY IT" title="The tools you would use.">
        <ToolTabs items={page.related.map((id) => [id, features[id]!])} />
      </Section>
      <Workflow />
      <Section eyebrow="THE DIFFERENCE" title="Flip the switch.">
        <Shift items={info.shifts} />
      </Section>
      <UseCases title="Where to start." items={page.uses} />
      <Related
        title="Other teams."
        items={Object.keys(solutions)
          .filter((other) => other !== slug)
          .sort((a, b) => Number(b > slug) - Number(a > slug))
          .slice(0, 3)
          .map((other) => ({
            title: solutions[other as Slug]!,
            text: solutionPages[other as Slug]!.problem,
            href: `/solutions/${other}`,
          }))}
      />
      <Start />
      <Faq items={info.faq} />
      <Cta title={page.headline} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          '@type': 'FAQPage',
          mainEntity: info.faq.map(([q, a]) => ({
            '@type': 'Question',
            name: q,
            acceptedAnswer: { '@type': 'Answer', text: a },
          })),
        })}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          '@type': 'BreadcrumbList',
          itemListElement: [
            ['Home', '/'],
            ['Solutions', '/solutions'],
            [name, `/solutions/${slug}`],
          ].map(([crumb, path], i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: crumb,
            item: new URL(path!, site).href,
          })),
        })}
      />
    </Shell>
  );
}
