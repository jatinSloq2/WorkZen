import type { Metadata } from 'next';
import { ImportScreen } from '@/features/csv-import/import-screen';

export const metadata: Metadata = { title: 'Import issues' };

export default function ImportPage() {
  return <ImportScreen />;
}
