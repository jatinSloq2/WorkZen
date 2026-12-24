import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.templates.title, docs.templates.intro, '/templates');

export default function Page() {
  return <Article id="templates" />;
}
