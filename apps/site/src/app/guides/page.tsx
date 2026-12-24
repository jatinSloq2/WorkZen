import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo('Team work management guides', docs.guides.intro, '/guides');

export default function Page() {
  return <Article id="guides" />;
}
