'use client';

import { UserPlus } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useOrg } from '@/features/organizations/org-context';
import { InvitationsTab } from '@/features/members/invitations-tab';
import { InviteDialog } from '@/features/members/invite-dialog';
import { MembersTab } from '@/features/members/members-tab';

export function MembersScreen() {
  const { organization, can } = useOrg();
  const canManage = can('members.manage');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [tab, setTab] = useState('members');

  // ?invite=1 opens the dialog, so the topbar and command palette can link straight to it.
  const inviteOpen = canManage && params.get('invite') === '1';
  const setInviteOpen = (open: boolean) => router.replace(open ? `${pathname}?invite=1` : pathname);

  return (
    <PageContainer>
      <PageHeader
        title="Members"
        description={`Everyone in ${organization.name}, and what they can do.`}
        actions={
          canManage && (
            <Button onClick={() => setInviteOpen(true)}>
              <UserPlus className="size-4" aria-hidden /> Invite a member
            </Button>
          )
        }
      />
      <Card>
        {canManage ? (
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="px-4">
              <TabsTrigger value="members">Members</TabsTrigger>
              <TabsTrigger value="invitations">Invitations</TabsTrigger>
            </TabsList>
            <TabsContent value="members">
              <MembersTab />
            </TabsContent>
            <TabsContent value="invitations">
              <InvitationsTab onInvite={() => setInviteOpen(true)} />
            </TabsContent>
          </Tabs>
        ) : (
          <MembersTab />
        )}
      </Card>
      {canManage && <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />}
    </PageContainer>
  );
}
