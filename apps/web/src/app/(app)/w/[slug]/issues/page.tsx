import type { Metadata } from 'next';
import { IssuesScreen } from './issues-screen';

export const metadata: Metadata = { title: 'Issues' };

export default function IssuesPage() {
  return <IssuesScreen />;
}
