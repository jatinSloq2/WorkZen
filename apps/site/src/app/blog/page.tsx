import { BlogIndex } from '@/components/sections/blog';
import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';

export const metadata = seo(
  'Blog on task and team management',
  'Short reads from Workhuddle on task ownership, planning, weekly reviews, workload and teamwork.',
  '/blog',
);

export default function Page() {
  return (
    <Shell
      eyebrow="BLOG"
      title="Notes on working well."
      intro="Short reads on ownership, planning and teamwork."
    >
      <BlogIndex />
    </Shell>
  );
}
