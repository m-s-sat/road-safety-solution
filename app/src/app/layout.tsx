import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Space_Grotesk } from 'next/font/google';
import 'leaflet/dist/leaflet.css';
import './globals.css';
import './map.css';

const space = Space_Grotesk({ subsets: ['latin'], variable: '--font-space', display: 'swap' });
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const jet = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jet', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'GoldenHour · crash response', template: '%s · GoldenHour' },
  description: 'Road crash response prototype: ambulance and hospital booked together, nearby people guided. All data simulated.',
  applicationName: 'GoldenHour',
};

export const viewport: Viewport = {
  themeColor: '#0a1020',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${space.variable} ${inter.variable} ${jet.variable}`}>
      <body>{children}</body>
    </html>
  );
}
