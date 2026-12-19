import type { Metadata } from 'next';
import { DataExportScreen } from '@/features/data-export/data-export-screen';

export const metadata: Metadata = { title: 'Data export' };

export default function DataExportPage() {
  return <DataExportScreen />;
}
