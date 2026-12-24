import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(
  docs.careers.title,
  'Careers at Workzen: open roles, how we like to work, what we look for and how to introduce yourself.',
  '/careers',
);

export default function Page() {
  return <Article id="careers" />;
}
