// Demo mode, no API key: edit the budget limit while the full scheme is generating.
// The scheme write-back must not revert it (12-03-scheme-stale-limit): the generating
// PlanModule is unmounted when the user switches to the budget tab, so it has to read
// the latest project state from the persistence layer, not its own closure or ref.
//
//   docker compose -p sf-e2e -f docker-compose.yml -f e2e/compose.e2e.yml -f e2e/compose.demo.yml up -d --build
//   pnpm e2e:edit-during-gen          # E2E_CHANNEL=chrome to use the local Chrome
import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:58080';
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const bodyHas = (t, timeout = 20000) =>
  page.waitForFunction((x) => document.body.innerText.includes(x), t, { timeout }).then(() => true, () => false);
const confirmIfAsked = async () => {
  await page.waitForTimeout(800);
  for (const role of ['alertdialog', 'dialog']) {
    const dlg = page.getByRole(role).last();
    if (await dlg.isVisible().catch(() => false)) {
      const btn = dlg.getByRole('button', { name: /先给初稿|确认重新生成|确认生成|确认替换|继续生成|确认/ }).first();
      if (await btn.isVisible().catch(() => false)) return btn.click();
    }
  }
};

// Hold the scheme response for 8 s so there is time to edit during generation.
let schemeHeld = false;
await page.route('**/api/v1/ai/plan/scheme', async (route) => {
  schemeHeld = true;
  await new Promise((r) => setTimeout(r, 8000));
  await route.continue();
});

await page.goto(`${BASE}/plan`);
await page.getByPlaceholder(/描述你的活动想法/).fill('下个月想给团队办一场轻松的团建，大概 20 人');
await page.getByRole('button', { name: /开始 AI 共策/ }).click();
await page.waitForURL(/\/workbench\//, { timeout: 30000 });
await page.getByPlaceholder('活动名称').waitFor({ timeout: 20000 });
await bodyHas('城市漫步寻宝');

const limitInput = page.locator('div:has(> span:text-is("预算上限")) input');
await page.getByRole('button', { name: '预算与准备' }).first().click();
const before = await limitInput.inputValue({ timeout: 10000 });
await page.getByRole('button', { name: '活动方案' }).first().click();

await page.getByText('草地野餐交流会', { exact: true }).last().click();
await page.getByRole('button', { name: '生成完整方案' }).click();
await confirmIfAsked();
for (let i = 0; i < 20 && !schemeHeld; i++) await page.waitForTimeout(250);
check('scheme request is in flight', schemeHeld);

// Edit the limit in the budget module while generation runs.
await page.getByRole('button', { name: '预算与准备' }).first().click();
await limitInput.fill('8888');
await limitInput.blur();
check('limit edited during generation', (await limitInput.inputValue()).replace(/\D/g, '') === '8888', `before=${before}`);

const done = await bodyHas('整理好完整方案', 30000);
check('scheme generated', done);
await page.waitForTimeout(1500);
await page.getByRole('button', { name: '预算与准备' }).first().click();
const after = (await limitInput.inputValue()).replace(/\D/g, '');
check('budget limit survives the scheme write-back', after === '8888', `after=${after}`);

const summary = await page.evaluate(() => {
  const all = [...document.querySelectorAll('*')].filter((e) => e.childElementCount === 0 && e.textContent?.includes('尚待确认'));
  return all.map((e) => e.textContent).join(' | ');
});
check('summary does not list budget as pending', !/尚待确认[^（]*预算/.test(summary), summary.slice(0, 80) || 'no pending line');

// requirements.budget mirrors the limit (BudgetModule writes both); the plan summary card shows it.
await page.getByRole('button', { name: '活动方案' }).first().click();
check('requirements budget shows 8888', await bodyHas('8,888', 5000));

await browser.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
