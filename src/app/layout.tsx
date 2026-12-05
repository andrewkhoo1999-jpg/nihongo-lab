import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AppProvider } from '@/components/app-context';
import { AppShell } from '@/components/app-shell';

export const metadata: Metadata = {
  title: '日本語 Lab — Japanese Immersion Lab',
  description: '個人化 AI 日文沉浸式學習系統：自然聽力、AI 口說、多維度複習與真實媒體沉浸',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: '日本語 Lab',
  },
};

export const viewport: Viewport = {
  themeColor: '#64836E',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-Hant" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;600;700&family=Noto+Sans+TC:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <AppProvider>
          <AppShell>{children}</AppShell>
        </AppProvider>
      </body>
    </html>
  );
}
