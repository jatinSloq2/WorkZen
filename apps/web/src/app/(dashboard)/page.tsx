'use client';

import { useMe } from '@/features/auth/hooks';

export default function HomePage() {
  const { data: user } = useMe();
  const firstName = user?.name.split(' ')[0];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        {firstName ? `Hello, ${firstName}` : 'Hello'}
      </h1>
      <div className="rounded-lg border border-dashed border-border p-8">
        <h2 className="font-medium">You’re not part of an organization yet</h2>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground">
          Projects and issues live inside an organization. Creating one, or accepting an invitation
          to one, is the next thing we’re building.
        </p>
      </div>
    </div>
  );
}
