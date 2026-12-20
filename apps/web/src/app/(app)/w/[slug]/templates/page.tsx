import type { Metadata } from 'next';
import { TemplatesTabs } from '@/features/project-templates/templates-tabs';

export const metadata: Metadata = { title: 'Issue templates' };

export default function TemplatesPage() {
  return <TemplatesTabs />;
}
