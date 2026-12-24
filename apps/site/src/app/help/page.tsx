import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.help.title, docs.help.intro, '/help');

export default function Page() {
  return <Article id="help" />;
}
