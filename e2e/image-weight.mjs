// Image bytes a page downloads: first screen, then after scrolling to the bottom.
// Needs only the static frontend (pnpm build && pnpm preview --port 4173), no backend.
//
//   node e2e/image-weight.mjs [path ...]      # default: / /scene
//   E2E_BASE=http://127.0.0.1:8080 E2E_CHANNEL=chrome node e2e/image-weight.mjs /scene
import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE || 'http://localhost:4173';
const paths = process.argv.slice(2).length ? process.argv.slice(2) : ['/', '/scene'];
const kb = (n) => `${(n / 1000).toFixed(1)} kB`;

const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
for (const path of paths) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const images = new Map();
  page.on('response', async (r) => {
    if (r.request().resourceType() !== 'image') return;
    const body = await r.body().catch(() => null);
    if (body) images.set(new URL(r.url()).pathname, body.length);
  });
  const sum = () => [...images.values()].reduce((a, b) => a + b, 0);

  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const firstScreen = sum();
  for (let i = 0; i < 40; i++) {
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(150);
  }
  await page.waitForLoadState('networkidle');
  const largest = [...images.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  console.log(`${path}  first screen ${kb(firstScreen)}  after scroll ${kb(sum())}  (${images.size} images)`);
  for (const [p, n] of largest) console.log(`    ${kb(n).padStart(10)}  ${p}`);
  await context.close();
}
await browser.close();
