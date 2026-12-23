import { notFound } from 'next/navigation';
import { Detail } from '@/components/sections/page-kit';
import { Dashboard } from '@/components/product-preview/dashboard';
import { features } from '@/content/routes';
import { featurePages } from '@/content/features';

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(features).map((slug) => ({ slug }));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const slug = (await params).slug as keyof typeof features;
  return { title: features[slug], description: featurePages[slug]?.intro };
}

export default async function Page({ params }: Props) {
  const slug = (await params).slug as keyof typeof features;
  const page = featurePages[slug];
  if (!page) notFound();
  return <Detail eyebrow="FEATURE" name={features[slug]!} page={page}><div className="wrap pt-16"><Dashboard /></div></Detail>;
}
