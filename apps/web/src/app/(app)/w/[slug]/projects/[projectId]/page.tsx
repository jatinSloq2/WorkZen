import type { Metadata } from 'next';
import { ProjectScreen } from './project-screen';

export const metadata: Metadata = { title: 'Project' };

export default function ProjectPage() {
  return <ProjectScreen />;
}
