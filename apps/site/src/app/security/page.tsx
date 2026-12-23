import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = { title: docs.security.title, description: docs.security.intro };

export default function Page() {
  return <Article id="security" />;
}
