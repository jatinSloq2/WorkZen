import type { Metadata } from 'next';
import { IssueScreen } from './issue-screen';

export const metadata: Metadata = { title: 'Issue' };

export default function IssuePage() {
  return <IssueScreen />;
}
