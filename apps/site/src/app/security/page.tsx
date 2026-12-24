import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.security.title, docs.security.intro, '/security');

export default function Page() {
  return <Article id="security" />;
}
