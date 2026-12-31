// What links to an element, by name: on Gela's page in the public world Sikelia, signed out, "Born here" counts and
// names whoever was born there, the rest come on one press, and a press on a name opens its page. At a desk and on a
// phone. Nothing is written anywhere; a run reads the world twice, so runs go a minute apart.
//   node walk/linked-list.mjs [base] [chromium|firefox|webkit]     (OUT=<folder> keeps the pictures)
import { chromium, firefox, webkit } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:5173';
const which = ['firefox', 'webkit'].includes(process.argv[3]) ? process.argv[3] : 'chromium';
const SIKELIA = '49501a68-179b-4a3c-8eaf-7f46f73d5fd2';
const GELA = process.env.ELEMENT ?? 'b31ab8cc-be06-4577-bb95-2684b902ac3c';
let failures = 0;
const check = (at, name, ok, got = '') => {
  if (!ok) failures++;
  console.log(`[${which} ${at}] ${ok ? 'ok  ' : 'FAIL'} ${name}${got === '' ? '' : `: ${got}`}`);
};
const watchdog = setTimeout(() => { console.error('linked-list: watchdog, 100 s'); process.exit(2); }, 100_000);
const browser = await { chromium, firefox, webkit }[which].launch();
for (const [at, viewport] of [['desk', { width: 1280, height: 800 }], ['390', { width: 390, height: 780 }]]) {
  const page = await browser.newPage({ viewport, ...(at === '390' && which !== 'firefox' ? { hasTouch: true, isMobile: true } : {}) });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(`${base}/#/w/${SIKELIA}/e/${GELA}`);
    await page.locator('h1.ename', { hasText: 'Gela' }).waitFor({ timeout: 30_000 });
    const born = page.locator('.linked section').filter({ has: page.locator('h3', { hasText: /^Born here · \d+$/ }) });
    await born.waitFor({ timeout: 4000 });
    const count = Number((await born.locator('h3').textContent()).split('· ')[1]);
    check(at, 'whoever was born there is counted', count > 40, count);
    if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/linked-${which}-${at}.png`, fullPage: true });
    await born.locator('.more').click();
    const names = await born.locator('a.chip').allTextContents();
    check(at, 'all of them are named', names.length === count && names.every((n) => n.trim() !== ''), names.length);
    check(at, 'nothing runs past the page', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const last = names[count - 1];
    await born.locator('a.chip').nth(count - 1).click();
    await page.locator('h1.ename', { hasText: last }).waitFor({ timeout: 5000 });
    const row = page.locator('.frow', { has: page.locator('dt', { hasText: 'Birthplace' }) });
    check(at, `${last} opens, and says so from the other side`, (await row.locator('dd').textContent()).includes('Gela'));
  } catch (e) {
    check(at, 'the walk came through', false, String(e.message).split('\n')[0]);
  }
  check(at, 'no error on the page', errors.length === 0, errors.join(' | '));
  await page.close();
}
clearTimeout(watchdog);
await browser.close();
process.exit(failures ? 1 : 0);
