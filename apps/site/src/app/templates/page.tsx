import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = { title: docs.templates.title, description: docs.templates.intro };

export default function Page() {
  return <Article id="templates" />;
}
