import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = { title: docs.privacy.title, description: docs.privacy.intro };

export default function Page() {
  return <Article id="privacy" />;
}
