import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.terms.title, docs.terms.intro, '/terms');

export default function Page() {
  return <Article id="terms" />;
}
