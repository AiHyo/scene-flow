// First-load size of the production build: the JS and CSS that dist/index.html
// references directly (entry script, modulepreload, stylesheets).
//
//   pnpm build && node scripts/first-load-size.mjs [distDir]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = process.argv[2] ?? 'dist';
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const refs = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]))];

const kb = (n) => `${(n / 1000).toFixed(1)} kB`; // same unit as the Vite build report
const totals = { js: { raw: 0, gzip: 0 }, css: { raw: 0, gzip: 0 } };
for (const ref of refs) {
  const buf = readFileSync(join(dist, ref));
  const gz = gzipSync(buf).length;
  const kind = ref.endsWith('.css') ? 'css' : 'js';
  totals[kind].raw += buf.length;
  totals[kind].gzip += gz;
  console.log(`${kind.padEnd(3)}  ${kb(buf.length).padStart(10)}  gzip ${kb(gz).padStart(9)}  ${ref}`);
}
for (const kind of ['js', 'css']) {
  console.log(`${kind.toUpperCase()} total: ${kb(totals[kind].raw)} (gzip ${kb(totals[kind].gzip)})`);
}
