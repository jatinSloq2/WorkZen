import type { Metadata } from 'next';
import { MyIssuesScreen } from './my-issues-screen';

export const metadata: Metadata = { title: 'My issues' };

export default function MyIssuesPage() {
  return <MyIssuesScreen />;
}
