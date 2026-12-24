import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.integrations.title, docs.integrations.intro, '/integrations');

export default function Page() {
  return <Article id="integrations" />;
}
