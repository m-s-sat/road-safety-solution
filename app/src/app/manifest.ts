import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'GoldenHour crash response',
    short_name: 'GoldenHour',
    description: 'Report a crash, get first-aid steps, and guide help. Prototype with simulated data.',
    start_url: '/report',
    display: 'standalone',
    background_color: '#0a1020',
    theme_color: '#0a1020',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
