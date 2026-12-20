import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Space_Grotesk } from 'next/font/google';
import { ConnectionGate } from '@/components/layout/ConnectionGate';
import 'leaflet/dist/leaflet.css';
import './globals.css';
import './map.css';

const space = Space_Grotesk({ subsets: ['latin'], variable: '--font-space', display: 'swap' });
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const jet = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jet', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Crash2Care · from crash to care', template: '%s · Crash2Care' },
  description: 'Road crash response prototype: ambulance and hospital booked together, nearby people guided. All data simulated.',
  applicationName: 'Crash2Care',
};

export const viewport: Viewport = {
  themeColor: '#0a1020',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning on these two tags only: browser extensions (password managers,
    // grammar and colour-picker tools, dark mode) add attributes to <html> and <body> before
    // React loads. It does not reach into the page, so real mismatches still show.
    <html lang="en" className={`${space.variable} ${inter.variable} ${jet.variable}`} suppressHydrationWarning>
      <body suppressHydrationWarning>
        {/* screens stay locked until the live connection to the server is up (the hosted server sleeps) */}
        <ConnectionGate>{children}</ConnectionGate>
      </body>
    </html>
  );
}
