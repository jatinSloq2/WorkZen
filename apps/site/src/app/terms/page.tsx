import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = { title: docs.terms.title, description: docs.terms.intro };

export default function Page() {
  return <Article id="terms" />;
}
