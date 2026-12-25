import { site } from '@/lib/seo/meta';
const sections = [
  ['Features', '#features'],
  ['Screens', '#screens'],
  ['Try it', '#platform'],
  ['Tour', '#tour'],
  ['Workload', '#workload'],
  ['FAQ', '#faq'],
];
const url = encodeURIComponent(site);
const share = [
  ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${url}`],
  ['X', `https://x.com/intent/post?url=${url}`],
  ['Email', `mailto:?subject=Workhuddle&body=${url}`],
];

export function Rails() {
  return (
    <>
      <nav aria-label="On this page" className="rail left-4">
        {sections.map(([label, href]) => (
          <a key={href} href={href}>
            {label}
          </a>
        ))}
      </nav>
      <div className="rail right-4">
        <span className="opacity-50">Share</span>
        {share.map(([label, href]) => (
          <a key={label} href={href} target="_blank" rel="noreferrer">
            {label}
          </a>
        ))}
      </div>
    </>
  );
}
