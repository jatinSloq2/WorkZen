import { seo } from '@/lib/seo/meta';
import { Shell, Cards, Faq } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { ReadNext } from '@/components/sections/read-next';

export const metadata = seo(
  'Pricing and what is included',
  'Workhuddle plans, member and project limits, the free trial and custom plans.',
  '/pricing',
);

export const revalidate = 300;

type Plan = {
  id: string;
  name: string;
  description: string;
  priceMonthly: number | null;
  priceQuarterly: number | null;
  priceYearly: number | null;
  currency: string;
  maxMembers: number | null;
  maxProjects: number | null;
  trialDays: number | null;
};

const api = process.env.API_ORIGIN ?? 'https://workhuddle-api.onrender.com';

/** The live plans, as platform admins set them. Empty if the API cannot be reached. */
async function getPlans(): Promise<Plan[]> {
  try {
    const res = await fetch(`${api}/api/v1/plans`, {
      next: { revalidate },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? ((await res.json()) as { data: Plan[] }).data : [];
  } catch {
    return [];
  }
}

const cap = (n: number | null) => n ?? 'Unlimited';

export default async function Page() {
  const plans = await getPlans();
  return (
    <Shell
      eyebrow="PRICING"
      title="Plans that grow with your team."
      intro="Start free. Every plan has the same features and differs by how many members and projects it allows."
    >
      <Section eyebrow="PLANS" title="Choose by team size.">
        {plans.length ? (
          <ul className="grid gap-5 md:grid-cols-3">
            {plans.map((plan) => (
              <li key={plan.id} className="panel lift p-7!">
                <h3 className="display text-3xl">{plan.name}</h3>
                <p className="mt-3 text-2xl font-bold text-(--primary-text)">
                  {plan.priceMonthly === 0
                    ? 'Free'
                    : plan.trialDays
                    ? `Free for ${plan.trialDays} days`
                    : plan.priceMonthly === null
                      ? 'Contact us'
                      : `${plan.currency} ${plan.priceMonthly} a month`}
                </p>
                {!!plan.priceQuarterly && !!plan.priceYearly && (
                  <p className="mt-1 text-sm opacity-80">
                    or {plan.currency} {plan.priceQuarterly} quarterly, {plan.currency}{' '}
                    {plan.priceYearly} yearly
                  </p>
                )}
                <p className="mt-3 opacity-80">{plan.description}</p>
                <ul className="mt-5 space-y-2 font-semibold">
                  <li>✓ {cap(plan.maxMembers)} members</li>
                  <li>✓ {cap(plan.maxProjects)} active projects</li>
                </ul>
                <a href={plan.priceMonthly === 0 || plan.trialDays ? '/signup' : '/contact'} className="btn mt-6">
                  {plan.priceMonthly === 0 || plan.trialDays ? 'Start free' : 'Get started'}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="panel p-7! text-lg">
            Plans could not be loaded just now. Please try again shortly or contact us.
          </p>
        )}
        <p className="mt-6 opacity-80">
          Need other limits? We can set up a custom plan for your workspace. Paid plans are bought inside the app through Razorpay, monthly, quarterly or yearly.
        </p>
      </Section>
      <Section eyebrow="INCLUDED TODAY" title="What is in the app.">
        <Cards
          items={[
            { title: 'Plan', text: 'Projects, milestones, issues, custom workflows and recurring work.' },
            { title: 'Follow', text: 'Blockers, daily updates, search and notifications.' },
            { title: 'Balance', text: 'Workload, time off, holidays and timesheets.' },
            { title: 'Control', text: 'Roles, two-factor sign-in, activity log, CSV import, data export and reports.' },
          ]}
        />
      </Section>
      <Section eyebrow="ASK US" title="Tell us these three things.">
        <Cards
          items={[
            { title: 'Team size', text: 'How many people will use the workspace.' },
            { title: 'Type of work', text: 'Projects, issues, recurring operations or a mix.' },
            { title: 'Current tools', text: 'What you use now and what is missing.', href: '/contact' },
          ]}
        />
      </Section>
      <Faq
        items={[
          ['How much does Workhuddle cost?', 'Current plans and prices are listed above. Where no price is shown, contact us.'],
          ['Is there a free plan?', 'Yes. The free plan has its own member and project limits.'],
          ['What happens when a paid period ends?', 'The workspace returns to the free plan limits. Your work is kept.'],
          [
            'Will I be charged without notice?',
            'No. Before you are asked to pay, you will be shown the price, billing period, taxes where they apply, renewal terms and how to cancel.',
          ],
          ['Can I take my data with me?', 'Yes. The app includes data export.'],
        ]}
      />
      <ReadNext
        title="Before you decide"
        links={[
          ['All features', '/features'],
          ['Comparisons', '/compare'],
          ['Terms', '/terms'],
          ['Contact us', '/contact'],
        ]}
      />
    </Shell>
  );
}
