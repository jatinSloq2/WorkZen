import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = { title: docs.accessibility.title, description: docs.accessibility.intro };

export default function Page() {
  return <Article id="accessibility" />;
}
