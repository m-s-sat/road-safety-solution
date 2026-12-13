// Copies ../models (the project's model folder) into public/models, so Next.js serves the
// weights to the browser. Runs before `npm run dev` and `npm run build` (predev / prebuild).
// Files that are already up to date (same size and time) are skipped.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(app, '..', 'models');
const dst = join(app, 'public', 'models');

if (!existsSync(src)) {
  // Inside the Docker build the models are copied in directly, so there is no ../models.
  console.log(existsSync(dst) ? '[models] using public/models as it is' : '[models] no models folder found; the camera will load the model from Google');
  process.exit(0);
}

let copied = 0;
let skipped = 0;
function sync(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const a = join(from, entry.name);
    const b = join(to, entry.name);
    if (entry.isDirectory()) {
      sync(a, b);
      continue;
    }
    if (entry.name === 'README.md' && from === src) continue;
    const sa = statSync(a);
    if (existsSync(b)) {
      const sb = statSync(b);
      if (sb.size === sa.size && Math.abs(sb.mtimeMs - sa.mtimeMs) < 1000) {
        skipped++;
        continue;
      }
    }
    copyFileSync(a, b);
    utimesSync(b, sa.atime, sa.mtime);
    copied++;
  }
}

sync(src, dst);
console.log(`[models] ${relative(app, src)} → ${relative(app, dst)}: ${copied} copied, ${skipped} up to date`);
