import type { Metadata } from 'next';
import { TeamsScreen } from './teams-screen';

export const metadata: Metadata = { title: 'Teams' };

export default function TeamsPage() {
  return <TeamsScreen />;
}
