import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import type { NextConfig } from 'next';

function readEnvFile(name: string): Record<string, string> {
  const file = join(process.cwd(), name);
  return existsSync(file) ? (parseEnv(readFileSync(file, 'utf8')) as Record<string, string>) : {};
}

/**
 * Production settings live in app/.env.prod. When the host sets APP_ENV=production, they are
 * loaded here, before the build puts the NEXT_PUBLIC_* values into the browser code.
 *
 * Next.js has already loaded any local .env files by now. Values that came from those files
 * give way to .env.prod; values the host set itself (its dashboard) win over .env.prod.
 */
function loadProductionEnv(): void {
  if (!/^prod(uction)?$/i.test(process.env.APP_ENV?.trim() ?? '')) return;
  const prod = readEnvFile('.env.prod');
  if (Object.keys(prod).length === 0) throw new Error('APP_ENV=production, but app/.env.prod is missing or empty');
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
  // team phones on the same Wi-Fi open the dev server at the laptop's address (live tests)
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.*.*.*'],
};

export default nextConfig;
