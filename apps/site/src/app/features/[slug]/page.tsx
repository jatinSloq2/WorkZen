import { Ribbon, Statement } from '@/components/sections/statement';
import { Workflow } from '@/components/sections/workflow';
import { statements } from '@/content/statements';
import { Workload } from '@/components/sections/workload';
import { FeatureHero } from '@/components/sections/feature-hero';
import { notFound } from 'next/navigation';
import { Detail } from '@/components/sections/page-kit';
import { Demo } from '@/components/sections/demos';
import { Section } from '@/components/sections/section';
import { detail } from '@/content/details';
import { Story, Shift } from '@/components/sections/story';
import { seo, jsonLd, site } from '@/lib/seo/meta';
import { features, searchTitles } from '@/content/routes';
import { featurePages } from '@/content/features';

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(features).map((slug) => ({ slug }));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const slug = (await params).slug as keyof typeof features;
  const { headline, intro } = featurePages[slug]!;
  return seo(searchTitles[slug]!, `${headline} ${intro}`, `/features/${slug}`);
}

export default async function Page({ params }: Props) {
  const slug = (await params).slug as keyof typeof features;
  const page = featurePages[slug];
  if (!page) notFound();
  const crumbs = [
    ['Home', '/'],
    ['Features', '/features'],
    [features[slug]!, `/features/${slug}`],
  ];
  const ld = {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, path], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: new URL(path!, site).href,
    })),
  };
  const info = detail(slug);
  return (
    <Detail
      faq={info.faq}
      hero={
        <FeatureHero
          chips={info.chapters.map((c) => c.title)}
          id={slug}
          title={page.headline}
          intro={page.intro}
        />
      }
      eyebrow="FEATURE"
      name={features[slug]!}
      page={page}
    >
      <div id="more" className="wrap scroll-mt-24 pt-20">
        <div className="panel p-6! md:p-10!">
          <Demo id={slug} />
        </div>
      </div>
      <Ribbon items={[...info.chapters.map((c) => c.title), ...page.uses]} />
      <Statement text={statements[slug]!} />
      <Section eyebrow="OVERVIEW" title={`What ${features[slug]!.toLowerCase()} means here.`}>
        <div className="grid gap-8 md:grid-cols-2">
          {info.intro.map((t) => (
            <p key={t} className="text-xl leading-9 opacity-85">
              {t}
            </p>
          ))}
        </div>
      </Section>
      <Section eyebrow="WALKTHROUGH" title="Scroll through it, step by step.">
        <Story chapters={info.chapters} />
      </Section>
      <Section eyebrow="THE DIFFERENCE" title="Flip the switch.">
        <Shift items={info.shifts} />
      </Section>
      {slug === 'workflow-management' && <Workflow />}
      {slug === 'team-workload' && <Workload />}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          '@type': 'FAQPage',
          mainEntity: info.faq.map(([name, text]) => ({
            '@type': 'Question',
            name,
            acceptedAnswer: { '@type': 'Answer', text },
          })),
        })}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(ld)} />
    </Detail>
  );
}
