import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/inter';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/jetbrains-mono';
import '@/styles/globals.css';
import { Header } from '@/components/navigation/header';
import { Footer } from '@/components/footer/footer';

export const metadata: Metadata = {
  title: { default: 'Workhuddle', template: '%s | Workhuddle' },
  description: 'Projects. People. Progress. All in one workspace.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3001'),
  openGraph: { siteName: 'Workhuddle', type: 'website' },
  // Set NEXT_PUBLIC_ALLOW_INDEXING=true at launch.
  robots:
    process.env.NEXT_PUBLIC_ALLOW_INDEXING === 'true'
      ? { index: true, follow: true }
      : { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Applies the saved theme before first paint. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{document.documentElement.dataset.theme=localStorage.getItem('theme')||'dark'}catch(e){}",
          }}
        />
      </head>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only">
          Skip to content
        </a>
        <Header />
        {children}
        <Footer />
      </body>
    </html>
  );
}
