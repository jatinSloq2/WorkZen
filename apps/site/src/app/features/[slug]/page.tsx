import { notFound } from 'next/navigation';
import { Detail } from '@/components/sections/page-kit';
import { Demo } from '@/components/sections/demos';
import { Section } from '@/components/sections/section';
import { details } from '@/content/details';
import { seo, jsonLd, site } from '@/lib/seo/meta';
import { features } from '@/content/routes';
import { featurePages } from '@/content/features';

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(features).map((slug) => ({ slug }));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const slug = (await params).slug as keyof typeof features;
  return seo(features[slug]!, featurePages[slug]!.intro, `/features/${slug}`);
}

export default async function Page({ params }: Props) {
  const slug = (await params).slug as keyof typeof features;
  const page = featurePages[slug];
  if (!page) notFound();
  const crumbs = [['Home', '/'], ['Features', '/features'], [features[slug]!, `/features/${slug}`]];
  const ld = { '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: new URL(path!, site).href })) };
  return <Detail eyebrow="FEATURE" name={features[slug]!} page={page}><div className="wrap pt-16"><Demo id={slug} /></div>
    <Section eyebrow="HOW IT WORKS" title={`${features[slug]!}, step by step.`}>
      <ol className="space-y-4">{details[slug]!.map(([h, t], i) => <li key={h} className="panel lift grid gap-3 p-6! md:grid-cols-[4rem_14rem_1fr]"><span className="display text-3xl text-(--primary-text)">0{i + 1}</span><h3 className="text-xl font-bold">{h}</h3><p className="leading-relaxed opacity-80">{t}</p></li>)}</ol>
    </Section><script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(ld)} /></Detail>;
}
