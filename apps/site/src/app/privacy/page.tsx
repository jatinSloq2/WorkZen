import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.privacy.title, docs.privacy.intro, '/privacy');

export default function Page() {
  return <Article id="privacy" />;
}
