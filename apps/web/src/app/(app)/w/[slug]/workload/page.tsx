import type { Metadata } from 'next';
import { WorkloadScreen } from '@/features/workload/workload-screen';

export const metadata: Metadata = { title: 'Workload' };

export default function WorkloadPage() {
  return <WorkloadScreen />;
}
