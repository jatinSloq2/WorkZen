import { notFound } from 'next/navigation';
import { Placeholder } from '@/components/ui/placeholder';
import { compare } from '@/content/routes';

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(compare).map((slug) => ({ slug }));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  return { title: compare[(await params).slug] };
}

export default async function Page({ params }: Props) {
  const title = compare[(await params).slug];
  if (!title) notFound();
  return <Placeholder title={title} />;
}
