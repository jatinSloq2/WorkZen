import type { Metadata } from 'next';
import { ReferenceScreen } from '@/features/api-keys/reference-screen';

export const metadata: Metadata = { title: 'API reference' };

export default function ApiReferencePage() {
  return <ReferenceScreen />;
}
