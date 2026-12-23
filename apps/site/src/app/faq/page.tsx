import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = { title: docs.faq.title, description: docs.faq.intro };

export default function Page() {
  return <Article id="faq" />;
}
