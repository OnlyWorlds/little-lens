// Coming nearer on the web: the wheel, a drag, the buttons, the keyboard and two fingers, on a small world from a file.
//   node walk/zoom-played.mjs [base] [chromium|firefox|webkit]
// Nothing leaves for another host. Touch is played in Chromium alone (the one engine that takes raw touches here).
import { chromium, firefox, webkit } from '@playwright/test';
import { writeWorldFile } from '@onlyworlds/sdk';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:5173';
const which = ['firefox', 'webkit'].includes(process.argv[3]) ? process.argv[3] : 'chromium';
const engine = { chromium, firefox, webkit }[which];
const W = '77777777-7777-7777-8777-777777777779';
const COUNT = 120;
const id = (n) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const enc = new TextEncoder();
const f = (path, body) => ({ path, data: enc.encode(JSON.stringify(body)) });
const parts = [f('world.json', { id: W, name: 'Small world' })];
for (let n = 1; n <= COUNT; n++) {
  const leader = n % 12 === 1 ? ((n + 11) % COUNT) + 1 : n - ((n - 1) % 12);
  parts.push(f(`elements/character/c${n}.json`, { id: id(n), name: `Person ${n}`, friends: [id(leader)] }));
}
const file = join(mkdtempSync(join(tmpdir(), 'll-zoom-')), 'small.owworld');
writeFileSync(file, writeWorldFile(parts, 'small'));

let fails = 0;
const check = (name, ok, got = '') => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${which} ${name}${ok ? '' : `  (${got})`}`); };
const browser = await engine.launch();

async function open(options) {
  const page = await (await browser.newContext(options)).newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(`${base}/#/`);
  await page.setInputFiles('input[type=file][accept]', file);
  await page.waitForSelector('.webcanvas');
  await page.waitForTimeout(200);
  return page;
}
/** The picture at rest: the same twice, a little apart. */
async function shot(page) {
  let last = '';
  for (let i = 0; i < 20; i++) {
    const now = await page.locator('.webcanvas').evaluate((c) => c.toDataURL());
    if (now === last) return now;
    last = now;
    await page.waitForTimeout(220);
  }
  return last;
}
const frame = (page) => page.locator('.webcanvas').boundingBox();
const off = (page, label) => page.locator(`.webzoom[aria-label="${label}"]`).getAttribute('aria-disabled');
/** A point over a dot inside the frame, and the name its line says; the buttons' corner is left alone. */
async function dot(page) {
  const b = await frame(page);
  const view = page.viewportSize();
  for (let y = b.y + 60; y < Math.min(b.y + b.height, view.height) - 60; y += 9) {
    for (let x = b.x + 80; x < b.x + b.width - 120; x += 9) {
      await page.mouse.move(x, y);
      if (await page.locator('.webtip').isVisible()) return { x, y, name: await page.locator('.webtip').innerText() };
    }
  }
  throw new Error('no dot found under the pointer');
}

const page = await open({ viewport: { width: 1280, height: 700 } });
const whole = await shot(page);
const b = await frame(page);
const mid = { x: b.x + b.width / 2, y: b.y + 200 };
if (!(await page.locator('.webzoom').count())) {
  check('the web has its zoom buttons', false, 'none');
  await browser.close();
  console.log('1 FAILED');
  process.exit(1);
}
check('at the whole web there is nothing to zoom out of', (await off(page, 'Zoom out')) === 'true' && (await off(page, 'Fit the whole web')) === 'true' && (await off(page, 'Zoom in')) === 'false');

// A drag over the whole web, let go on a dot.
const on = await dot(page);
const home = await page.evaluate(() => location.hash);
await page.mouse.move(on.x - 150, on.y + 30);
await page.mouse.down();
await page.mouse.move(on.x, on.y, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(150);
check('a drag over the whole web opens nothing', (await page.evaluate(() => location.hash)) === home && (await page.locator('.webcanvas').count()) === 1, await page.evaluate(() => location.hash));

if ((await page.evaluate(() => location.hash)) !== home) { await page.goBack(); await page.waitForSelector('.webcanvas'); }
// A gentle wheel, slower than the web comes to rest.
await page.mouse.move(mid.x, mid.y);
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -33); await page.waitForTimeout(220); }
check('a gentle wheel comes nearer too', (await shot(page)) !== whole && (await off(page, 'Zoom out')) === 'false');
await page.mouse.wheel(0, 90);
await page.waitForTimeout(400);
check('and back out to a hair from the whole web is the whole web', (await off(page, 'Zoom out')) === 'true');

await page.mouse.move(mid.x, mid.y);
for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
const near = await shot(page);
check('the wheel comes nearer', near !== whole && (await off(page, 'Zoom out')) === 'false');
check('and the page stays where it was', (await page.evaluate(() => scrollY)) === 0, String(await page.evaluate(() => scrollY)));

const at = await dot(page);
const before = await page.evaluate(() => location.hash);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(at.x + i * 12, at.y + i * 6);
await page.mouse.up();
await page.waitForTimeout(100);
const moved = await shot(page);
check('a drag that starts on a dot moves the web', moved !== near);
check('and opens nothing', (await page.evaluate(() => location.hash)) === before, await page.evaluate(() => location.hash));
await page.mouse.move(at.x + 120, at.y + 60);
check('the dot came along under the pointer', (await page.locator('.webtip').isVisible()) && (await page.locator('.webtip').innerText()) === at.name, await page.locator('.webtip').innerText().catch(() => 'no name'));

await page.mouse.click(at.x + 120, at.y + 60);
await page.waitForFunction((h) => location.hash !== h, before).catch(() => {});
check('a press there opens that element', (await page.title()).includes(at.name) || (await page.locator('main').innerText()).includes(at.name), `${await page.title()} for ${at.name}`);
await page.goBack();
await page.waitForSelector('.webcanvas');
await page.mouse.move(2, 2);
check('back from it the person stands where they stood', (await shot(page)) === moved);

// Let go outside the web, then move back over it with nothing held.
await page.mouse.move(b.x + 300, b.y + 150);
await page.mouse.down();
await page.mouse.move(b.x + 300, 4, { steps: 4 });
await page.mouse.up();
const let_go = await shot(page);
await page.mouse.move(b.x + 420, b.y + 260, { steps: 4 });
await page.mouse.move(2, 2);
check('a drag let go outside the web is over', (await shot(page)) === let_go);

// A search whose only find is out of view shows the whole web.
// Forced: at the nearest the button says it is spent, and Playwright would wait for it.
for (let i = 0; i < 12; i++) await page.locator('.webzoom[aria-label="Zoom in"]').click({ force: true });
check('the buttons come as near as it goes', (await off(page, 'Zoom in')) === 'true');
let shown = 'never';
for (const n of [13, 37, 61, 85, 109]) {
  await page.fill('.search', `Person ${n}`);
  await page.waitForTimeout(60);
  if ((await off(page, 'Zoom out')) === 'true') { shown = `Person ${n}`; break; }
}
check('a find out of view brings the whole web back', shown !== 'never', shown);
await page.fill('.search', '');
await page.mouse.move(2, 2);
check('the whole web is drawn as it was first', (await shot(page)) === whole);

await page.locator('.webzoom[aria-label="Zoom in"]').focus();
await page.keyboard.press('Enter');
check('Enter on Zoom in comes nearer', (await shot(page)) !== whole);
await page.locator('.webzoom[aria-label="Fit the whole web"]').focus();
await page.keyboard.press('Enter');
check('Enter on Fit brings the whole web back', (await shot(page)) === whole);
check('and the keyboard keeps its place', (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Fit the whole web');

// With the keyboard on the buttons, the arrow keys move the web.
for (let i = 0; i < 3; i++) await page.locator('.webzoom[aria-label="Zoom in"]').click({ force: true });
const still = await shot(page);
await page.keyboard.press('ArrowRight');
check('an arrow key on the buttons moves the web', (await shot(page)) !== still);
check('Alt and an arrow stay the browser\'s', await page.locator('.webzoom').first().evaluate((b) => b.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true }))));
// A search made on the List, whose find is out of the near view, comes back to the whole web.
for (let i = 0; i < 8; i++) await page.locator('.webzoom[aria-label="Zoom in"]').click({ force: true });
const missed = [];
for (const n of [13, 37, 61, 85, 109]) {
  await page.click('a[href$="view=list"]');
  await page.waitForSelector('.cards');
  await page.fill('.search', `Person ${n}`);
  await page.goBack();
  await page.waitForSelector('.webcanvas');
  if ((await off(page, 'Zoom out')) === 'true') break;
  missed.push(n);
}
check('a find from the List, out of the near view, shows the whole web', missed.length < 5, missed.join(' '));
await page.fill('.search', '');
// Beside a lone lit dot, the buttons go toward it, never into empty space.
await page.fill('.search', 'Person 100');
for (let i = 0; i < 12; i++) await page.locator('.webzoom[aria-label="Zoom in"]').click({ force: true });
await page.waitForTimeout(300);
check('Zoom in keeps what is lit in view', (await off(page, 'Zoom in')) === 'true');
await page.fill('.search', 'Person 10');
check('and it is there', (await off(page, 'Zoom in')) === 'true', 'the whole web came back');
await page.fill('.search', '');
await page.locator('.webzoom[aria-label="Fit the whole web"]').click({ force: true });

await page.mouse.move(mid.x, mid.y);
await page.mouse.wheel(0, 200);
await page.waitForTimeout(400);
check('the wheel turned away from the whole web scrolls the page', (await page.evaluate(() => scrollY)) > 0);
// A short window, scrolled until the web covers it: the wheel must still lead back up.
await page.setViewportSize({ width: 1280, height: 520 });
await page.waitForTimeout(300);
await page.mouse.move(640, 260);
for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(40); }
await page.waitForTimeout(400);
const low = await page.evaluate(() => scrollY);
const over = await frame(page);
check('the web covers a short window', over.y < 0 && over.y + over.height > 500, JSON.stringify(over));
for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(40); }
await page.waitForTimeout(400);
check('the wheel turned back scrolls up to the buttons, and the web stays whole', (await page.evaluate(() => scrollY)) < low - 100 && (await off(page, 'Zoom out')) === 'true', `${low} to ${await page.evaluate(() => scrollY)}`);
await page.mouse.move(640, 400);
await page.mouse.wheel(0, -100);
await page.waitForTimeout(300);
check('and the next turn comes nearer', (await off(page, 'Zoom out')) === 'false');
check('no page error', page.errors.length === 0, page.errors.join(' | '));
await page.context().close();

if (which === 'chromium') {
  const phone = await open({ viewport: { width: 390, height: 480 }, hasTouch: true, isMobile: true });
  const cdp = await phone.context().newCDPSession(phone);
  const touch = async (type, points) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i })) }); await phone.waitForTimeout(16); };
  const all = await shot(phone);
  const room = await phone.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  check('the phone page has room to scroll', room > 100, String(room));
  let p = await frame(phone);
  await touch('touchStart', [[180, 440]]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [[180, 440 - i * 14]]);
  await touch('touchEnd', []);
  await phone.waitForTimeout(300);
  check('one finger on the whole web scrolls the page', (await phone.evaluate(() => scrollY)) > 40 && (await shot(phone)) === all, String(await phone.evaluate(() => scrollY)));
  p = await frame(phone);
  const y = Math.max(p.y, 0) + 140;
  await touch('touchStart', [[150, y]]);
  // (Raw touches cannot lift one of two here, so these are the page's own pointer events.)
  const finger = (type, pid, x) => phone.locator('.webcanvas').evaluate((c, [type, pid, x]) => {
    const box = c.getBoundingClientRect();
    c.dispatchEvent(new PointerEvent(type, { pointerId: pid, isPrimary: pid === 11, pointerType: 'touch', button: type === 'pointermove' ? -1 : 0, buttons: 1, clientX: box.left + x, clientY: box.top + 150, bubbles: true }));
  }, [type, pid, x]);
  await finger('pointerdown', 11, 130);
  await finger('pointerdown', 12, 210);
  await finger('pointermove', 12, 240);
  await finger('pointerup', 12, 240);
  const left = await shot(phone);
  for (let i = 1; i <= 4; i++) await finger('pointermove', 11, 130 + i * 15);
  await finger('pointerup', 11, 190);
  check('a finger left from a pinch moves the web', (await shot(phone)) !== left);
  // Together until a hair from the whole web: it is the whole web, and the page scrolls again.
  await phone.locator('.webzoom[aria-label="Fit the whole web"]').evaluate((e) => e.click());
  await phone.waitForTimeout(200);
  await touch('touchStart', [[150, y], [250, y]]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [[150 - i * 0.4, y], [250 + i * 0.4, y]]);
  await touch('touchEnd', []);
  await shot(phone);
  check('a hair from the whole web is the whole web', (await off(phone, 'Zoom out')) === 'true');
  check('no page error on a phone', phone.errors.length === 0, phone.errors.join(' | '));
}
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exit(fails ? 1 : 0);
