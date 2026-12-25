import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.accessibility.title, 'How this website supports keyboard use, visible focus and reduced motion, what has not been audited and how to report a barrier.', '/accessibility');

export default function Page() {
  return <Article id="accessibility" />;
}
