import type { Metadata } from 'next';
import '@fontsource-variable/schibsted-grotesk';
import './globals.css';
import { APP_NAME } from '@/lib/config';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: 'Plan work, assign owners, review results and balance workload.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
