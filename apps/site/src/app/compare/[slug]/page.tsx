import { notFound } from 'next/navigation';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Faq, Cta } from '@/components/sections/endmatter';
import { compare } from '@/content/routes';
import { ReadNext } from '@/components/sections/read-next';
import { rivals } from '@/content/competitors';
import { seo, jsonLd, site } from '@/lib/seo/meta';

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(compare).map((slug) => ({ slug }));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const rival = rivals[slug];
  if (!rival) return {};
  return seo(
    `Workhuddle vs ${rival.name}: a ${rival.name} alternative`,
    `Workhuddle vs ${rival.name}: features side by side, where ${rival.name} is stronger and which teams each one suits.`,
    `/compare/${slug}`,
  );
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const rival = rivals[slug];
  if (!rival) notFound();
  const crumbs = [
    ['Home', '/'],
    ['Comparisons', '/compare'],
    [`vs ${rival.name}`, `/compare/${slug}`],
  ];
  const data = {
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map(([name, path], i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name,
          item: new URL(path!, site).href,
        })),
      },
      {
        '@type': 'FAQPage',
        mainEntity: rival.faq.map(([name, text]) => ({
          '@type': 'Question',
          name,
          acceptedAnswer: { '@type': 'Answer', text },
        })),
      },
    ],
  };
  return (
    <Shell
      eyebrow="COMPARE"
      title={`Workhuddle vs ${rival.name}`}
      intro={`Looking for a ${rival.name} alternative? Here is what differs, including where ${rival.name} is stronger.`}
    >
      <Section eyebrow="OVERVIEW" title={`What ${rival.name} is.`}>
        <p className="max-w-3xl text-lg leading-8 opacity-85">{rival.summary}</p>
      </Section>
      <Section eyebrow="SIDE BY SIDE" title="What differs.">
        <div className="panel overflow-hidden p-1!">
          <table className="w-full text-left text-sm sm:text-base">
            <thead>
              <tr>
                <th className="p-3">Area</th>
                <th className="p-3">{rival.name}</th>
                <th className="p-3 text-(--primary-text)">Workhuddle</th>
              </tr>
            </thead>
            <tbody>
              {rival.rows.map(([area, them, us]) => (
                <tr key={area} className="border-t border-(--line) align-top">
                  <th className="p-3">{area}</th>
                  <td className="p-3">{them}</td>
                  <td className="p-3">{us}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section eyebrow="CHOOSING" title="Which should you pick?">
        <div className="grid gap-5 md:grid-cols-2">
          <p className="panel p-7! text-lg">
            Choose {rival.name} if {rival.them}
          </p>
          <p className="panel p-7! text-lg">Choose Workhuddle if {rival.us}</p>
        </div>
        <p className="mt-6 text-sm opacity-70">
          Based on{' '}
          <a href={rival.source} className="underline" rel="nofollow noreferrer">
            {rival.name}’s own pages
          </a>
          , checked December 2026. Features and plans change. {rival.name} is a trademark of its
          owner; we are not affiliated.
        </p>
      </Section>
      <Faq items={rival.faq} />
      <ReadNext
        title="Look closer at Workhuddle"
        links={[
          ['All features', '/features'],
          ['Task management', '/features/task-management'],
          ['Pricing', '/pricing'],
        ]}
      />
      <Cta title="Try both with one real project." />
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(data)} />
    </Shell>
  );
}
