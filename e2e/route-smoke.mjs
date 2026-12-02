// Route smoke test for the lazily loaded pages: open the home page, then navigate
// client-side to every route and check that each one renders without an uncaught
// error or a failed chunk load. Needs only the static frontend; API calls may fail.
//
//   pnpm build && pnpm preview --port 4173 &
//   E2E_CHANNEL=chrome node e2e/route-smoke.mjs
import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE || 'http://localhost:4173';
const PATHS = ['/inspiration', '/cases', '/scene', '/plaza', '/plan', '/resources', '/workbench/x', '/preview/x', '/projects', '/nope', '/'];

const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error' && /dynamically imported|Loading chunk|Suspense/i.test(m.text())) errors.push(m.text());
});

await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
let failed = 0;
for (const path of PATHS) {
  await page.evaluate((url) => {
    history.pushState({}, '', url);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
  const text = (await page.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  const ok = text.length > 0;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${path.padEnd(14)} ${text.slice(0, 30)}`);
}
console.log(errors.length ? `errors:\n  ${errors.join('\n  ')}` : 'errors: none');

// Stale deployment: the chunk an old tab asks for is gone. Expect exactly one full
// reload, then the error boundary instead of a reload loop.
const stale = await (await browser.newContext()).newPage();
await stale.route(/\/assets\/Cases-[^/]+\.js$/, (route) => route.fulfill({ status: 404, body: '' }));
let loads = 0;
stale.on('load', () => loads++);
await stale.goto(`${BASE}/`, { waitUntil: 'networkidle' });
await stale.evaluate(() => {
  history.pushState({}, '', '/cases');
  dispatchEvent(new PopStateEvent('popstate'));
});
await stale.waitForTimeout(3000);
const fallback = await stale.getByText('应用发生错误').isVisible().catch(() => false);
const staleOk = loads === 2 && fallback;
if (!staleOk) failed++;
console.log(`${staleOk ? 'PASS' : 'FAIL'}  stale chunk: ${loads - 1} reload(s), error boundary ${fallback ? 'shown' : 'missing'}`);

await browser.close();
process.exit(failed || errors.length ? 1 : 0);
