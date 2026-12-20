'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageContainer } from '@/components/layout/page';
import { useOrg } from '@/features/organizations/org-context';
import { TemplatesScreen } from '@/features/templates/templates-screen';
import { ProjectTemplatesTab } from './project-templates-tab';

/**
 * The Templates screen with its two tabs. The issue templates screen is the existing component,
 * unchanged. People who cannot create projects see it without tabs.
 */
export function TemplatesTabs() {
  const { can } = useOrg();
  if (!can('projects.create')) return <TemplatesScreen />;
  return (
    <Tabs defaultValue="issues">
      <div className="px-4 pt-3 sm:px-6">
        <TabsList aria-label="Template kinds">
          <TabsTrigger value="issues">Issue templates</TabsTrigger>
          <TabsTrigger value="projects">Project templates</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="issues">
        <TemplatesScreen />
      </TabsContent>
      <TabsContent value="projects">
        <PageContainer>
          <h1 className="mb-4 text-xl font-semibold">Project templates</h1>
          <ProjectTemplatesTab />
        </PageContainer>
      </TabsContent>
    </Tabs>
  );
}
