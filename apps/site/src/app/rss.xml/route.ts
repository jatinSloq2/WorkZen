import { posts } from '@/content/library';
import { postMeta } from '@/content/post-meta';
import { site, siteName } from '@/lib/seo/meta';

export const dynamic = 'force-static';

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function GET() {
  const items = Object.entries(posts)
    .filter(([slug]) => !postMeta[slug]?.noindex)
    .map(([slug, post]) => {
      const url = `${site}/blog/${slug}`;
      const date = postMeta[slug]?.published;
      return `<item><title>${escape(post.title)}</title><link>${url}</link><guid>${url}</guid><description>${escape(post.intro)}</description>${date ? `<pubDate>${new Date(date).toUTCString()}</pubDate>` : ''}</item>`;
    });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${siteName} blog</title><link>${site}/blog</link><description>Task ownership, planning, workload and teamwork.</description>${items.join('')}</channel></rss>`,
    { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } },
  );
}
