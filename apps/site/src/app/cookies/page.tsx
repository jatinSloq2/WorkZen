import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = { title: docs.cookies.title, description: docs.cookies.intro };

export default function Page() {
  return <Article id="cookies" />;
}
