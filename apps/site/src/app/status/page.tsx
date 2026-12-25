import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = {
  ...seo(
    docs.status.title,
    'Workhuddle service availability, what to do if something is not working and how to report a security concern.',
    '/status',
  ),
  robots: { index: false, follow: true },
};

export default function Page() {
  return <Article id="status" />;
}
