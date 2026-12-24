import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.faq.title, docs.faq.intro, '/faq');

export default function Page() {
  return <Article id="faq" />;
}
