import { seo } from '@/lib/seo/meta';
import { notFound } from 'next/navigation';
import { Detail } from '@/components/sections/page-kit';

import { solutions } from '@/content/routes';
import { solutionPages } from '@/content/solutions';

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(solutions).map((slug) => ({ slug }));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const slug = (await params).slug as keyof typeof solutions;
  return seo(solutions[slug]!, solutionPages[slug]?.intro ?? '', `/solutions/${slug}`);
}

export default async function Page({ params }: Props) {
  const slug = (await params).slug as keyof typeof solutions;
  const page = solutionPages[slug];
  if (!page) notFound();
  return <Detail eyebrow="SOLUTION" name={solutions[slug]!} page={page}></Detail>;
}
