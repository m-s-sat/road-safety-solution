import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import type { NextConfig } from 'next';

function readEnvFile(name: string): Record<string, string> {
  const file = join(process.cwd(), name);
  return existsSync(file) ? (parseEnv(readFileSync(file, 'utf8')) as Record<string, string>) : {};
}

/**
 * Production settings live in app/.env.prod (kept out of git). When APP_ENV=production and the
 * file is there (a local production build), it is loaded here, before the build puts the
 * NEXT_PUBLIC_* values into the browser code. On a host such as Vercel the file is not in the
 * repository, so the same values are set in the host's dashboard instead.
 *
 * Next.js has already loaded any local .env files by now. Values that came from those files
 * give way to .env.prod; values the host set itself (its dashboard) win over .env.prod.
 */
function loadProductionEnv(): void {
  if (!/^prod(uction)?$/i.test(process.env.APP_ENV?.trim() ?? '')) return;
  const prod = readEnvFile('.env.prod');
  if (Object.keys(prod).length === 0) {
    if (!process.env.NEXT_PUBLIC_API_URL) {
      console.warn('[env] APP_ENV=production but no app/.env.prod and no NEXT_PUBLIC_API_URL: the app will call localhost');
    }
    return;
  }
  const fromLocalFiles: Record<string, string> = {
    ...readEnvFile('.env'),
    ...readEnvFile('.env.production'),
    ...readEnvFile('.env.local'),
    ...readEnvFile('.env.production.local'),
  };
  for (const [key, value] of Object.entries(prod)) {
    const now = process.env[key];
    if (now === undefined || now === fromLocalFiles[key]) process.env[key] = value;
  }
}

loadProductionEnv();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Tailwind CSS v4 through its Turbopack loader (the setup Next.js 16 documents)
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
      },
    },
  },
  // team phones on the same Wi-Fi open the dev server at the laptop's address (live tests)
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.*.*.*'],
};

export default nextConfig;
