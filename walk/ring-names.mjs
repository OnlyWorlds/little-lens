// The names around an element's ring stay inside the drawing: every label's box against the svg's own width, on
// three well-linked elements of the public world Sikelia, signed out. Nothing is written anywhere.
//   node walk/ring-names.mjs [base] [chromium|firefox|webkit]     (OUT=<png> keeps a picture of the first)
import { chromium, firefox, webkit } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:5173';
const which = ['firefox', 'webkit'].includes(process.argv[3]) ? process.argv[3] : 'chromium';
const SIKELIA = '49501a68-179b-4a3c-8eaf-7f46f73d5fd2';
const ELEMENTS = { Gelon: 'c5db7456-030a-4642-84b8-aae8138320b0', Hippocrates: 'e77833d2-4549-48f2-8e7c-1845f2b83f83', Syrakousai: 'd4eec7b8-5dca-4da5-8b66-eea612c268c8' };
let failures = 0;
const watchdog = setTimeout(() => {
  console.error('ring-names: watchdog, 90 s');
  process.exit(2);
}, 90_000);
const browser = await ({ chromium, firefox, webkit }[which]).launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
await page.goto(`${base}/#/open/${SIKELIA}/element/${ELEMENTS.Gelon}`);
for (const [name, id] of Object.entries(ELEMENTS)) {
  await page.evaluate((h) => { location.hash = h; }, `#/w/${SIKELIA}/e/${id}`);
  await page.locator('h1.ename', { hasText: name }).waitFor({ timeout: 45_000 });
  await page.locator('svg.radial').waitFor();
  const r = await page.evaluate(() => {
    const s = document.querySelector('svg.radial');
    const { width, height } = s.viewBox.baseVal;
    const labels = [...s.querySelectorAll('text.r-label')].map((t) => ({ t: t.textContent, b: t.getBBox() }));
    const out = labels.filter(({ b }) => b.x < 0 || b.y < 0 || b.x + b.width > width || b.y + b.height > height);
    return { labels: labels.length, out: out.map((l) => l.t) };
  });
  const ok = r.labels > 5 && r.out.length === 0;
  if (!ok) failures++;
  console.log(`[${which}] ${ok ? 'ok  ' : 'FAIL'} ${name}: ${r.labels} names, ${r.out.length} past the edge ${r.out.join(' | ')}`);
  if (process.env.OUT && name === 'Gelon') await page.screenshot({ path: process.env.OUT });
}
clearTimeout(watchdog);
await browser.close();
process.exit(failures ? 1 : 0);
