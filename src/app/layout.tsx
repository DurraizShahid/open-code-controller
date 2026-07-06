import type { Metadata } from 'next';
import './globals.css';
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";
import { ThemeProvider } from '@/components/theme-provider';
import { BottomDock } from '@/components/BottomDock';

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

export const metadata: Metadata = {
  title: 'OpenCode Controller',
  description: 'Automate OpenCode with prompt queues',
  icons: {
    icon: '/logo.svg',
    apple: '/logo.svg',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable)} suppressHydrationWarning>
      <head>
        {/*
          frame-ancestors is NOT supported in <meta> CSP tags (browser ignores it with a warning).
          It only works in HTTP response headers. If you need frame-ancestors protection,
          move the entire CSP to next.config.js `headers()` or your reverse proxy config.
        */}
        <meta
          httpEquiv="Content-Security-Policy"
          content="default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' http://localhost:* ws://localhost:*; form-action 'none'; base-uri 'self'"
        />
      </head>
      <body>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange={false}
        >
          <div className="pb-24">
            {children}
          </div>
          <BottomDock />
        </ThemeProvider>
      </body>
    </html>
  );
}
