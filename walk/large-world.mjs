// A large world's web: 2,400 elements from a file. It is laid out in a worker while the page answers, kept when the
// person comes back, drawn by the page itself where no worker runs, and its dots leave each other room.
//   node walk/large-world.mjs [base] [chromium|firefox|webkit]
// Nothing leaves for another host. No check reads a clock: each asks what ran and what answered.
import { chromium, firefox, webkit } from '@playwright/test';
import { writeWorldFile } from '@onlyworlds/sdk';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:5173';
const which = ['firefox', 'webkit'].includes(process.argv[3]) ? process.argv[3] : 'chromium';
const engine = { chromium, firefox, webkit }[which];
const W = '77777777-7777-7777-8777-777777777778';
const COUNT = 2400;
const id = (n) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const enc = new TextEncoder();
const f = (path, body) => ({ path, data: enc.encode(JSON.stringify(body)) });
// Each is a friend of its leader, one in every forty, and the leaders of one another.
const parts = [f('world.json', { id: W, name: 'Large world' })];
for (let n = 1; n <= COUNT; n++) {
  const leader = n % 40 === 1 ? (n + 39) % COUNT + 1 : n - ((n - 1) % 40);
  parts.push(f(`elements/character/c${n}.json`, { id: id(n), name: n === 1 ? 'Ada Vane' : `Person ${n}`, friends: [id(leader)] }));
}
const file = join(mkdtempSync(join(tmpdir(), 'll-large-')), 'large.owworld');
writeFileSync(file, writeWorldFile(parts, 'large'));

let fails = 0;
const check = (name, ok, got = '') => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${which} ${name}${ok ? '' : `  (${got})`}`); };
const browser = await engine.launch();

async function open(noWorker) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript((refuse) => {
    const Real = window.Worker;
    window.__workers = 0;
    window.Worker = class extends Real {
      constructor(...a) {
        window.__workers++;
        if (refuse) throw new Error('refused');
        super(...a);
      }
    };
  }, noWorker);
  await page.goto(`${base}/#/`);
  await page.setInputFiles('input[type=file][accept]', file);
  await page.waitForSelector('.webcanvas', { timeout: 30000 });
  return page;
}
const drawn = (page) => page.waitForFunction(() => document.querySelector('.webcanvas') && !document.querySelector('.webwaits'), null, { timeout: 60000 }).then(() => true, () => false);
/** The share of the web's pixels a dot covers, edge dots and all. */
const inked = (page) => page.evaluate(() => {
  const c = document.querySelector('.webcanvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) n++;
  return n / (d.length / 4);
});
const workers = (page) => page.evaluate(() => window.__workers);

const page = await open(false);
const wait = await page.locator('.webwaits').innerText({ timeout: 2000 }).catch(() => '');
check('while it is laid out the page says so', wait.includes('Laying out 2,400 elements'), wait);
// Pressed during the layout: the List answers, and the layout it left is dropped.
await page.click('a[href$="view=list"]', { timeout: 3000 }).catch(() => {});
check('the List answers while the web is laid out', await page.waitForSelector('.cards', { timeout: 5000 }).then(() => true, () => false));
await page.goBack();
check('the web is drawn', await drawn(page));
const first = await workers(page);
check('a worker laid it out', first >= 1, String(first));
const share = await inked(page);
check('the dots are drawn and leave room between them', share > 0.005 && share < 0.2, share.toFixed(3));
const shot = async () => page.locator('.webcanvas').evaluate((c) => c.toDataURL());
const before = await shot();
await page.click('a[href$="view=list"]');
await page.waitForSelector('.cards');
await page.goBack();
await drawn(page);
check('coming back draws the same web with no new layout', (await workers(page)) === first && (await shot()) === before, String(await workers(page)));
await page.setViewportSize({ width: 900, height: 900 });
await page.waitForFunction(() => document.querySelector('.webcanvas').clientWidth < 900);
check('a narrower window fits the kept web, no new layout', (await workers(page)) === first && (await inked(page)) > 0.005, String(await workers(page)));
check('no page error', page.errors.length === 0, page.errors.join(' | '));
await page.close();

const bare = await open(true);
check('where no worker runs the page draws it itself', (await drawn(bare)) && (await inked(bare)) > 0.005 && (await workers(bare)) === 1, String(await workers(bare)));
check('and says no error', bare.errors.length === 0, bare.errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exit(fails ? 1 : 0);
