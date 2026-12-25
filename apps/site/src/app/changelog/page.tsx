import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = {
  ...seo(
    docs.changelog.title,
    'Workhuddle release notes and the features available in the app today, from projects and issues to reports.',
    '/changelog',
  ),
  robots: { index: false, follow: true },
};

export default function Page() {
  return <Article id="changelog" />;
}
