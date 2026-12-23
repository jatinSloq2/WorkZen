import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = { title: docs.changelog.title, description: docs.changelog.intro };

export default function Page() {
  return <Article id="changelog" />;
}
