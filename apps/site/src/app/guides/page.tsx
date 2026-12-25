import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Handbook } from '@/components/sections/handbook';
import { Cta } from '@/components/sections/cta';

const intro = 'Eight chapters on planning, ownership and review, with a checklist for each.';

export const metadata = seo('Team work management guides', intro, '/guides');

export default function Page() {
  return (
    <Shell eyebrow="GUIDES" title="The team work handbook." intro={intro}>
      <Handbook />
      <Cta title="Try these habits on real work." />
    </Shell>
  );
}
