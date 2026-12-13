import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Crash2Care · from crash to care',
    short_name: 'Crash2Care',
    description: 'Report a crash, get first-aid steps, and guide help. Prototype with simulated data.',
    start_url: '/report',
    display: 'standalone',
    background_color: '#0a1020',
    theme_color: '#0a1020',
    // drawn by scripts/make-icons.py from the same shapes as app/icon.svg
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
