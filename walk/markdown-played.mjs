// A text field's Markdown, drawn: a world file whose Character's description holds the standard's set, a link to an
// element the file holds, one to an element it does not, raw HTML and a picture. Read on the element's page.
//   node walk/markdown-played.mjs [base] [chromium|firefox|webkit]
// Every request is counted: a picture is never fetched, and nothing leaves for another host.
import { chromium, firefox, webkit } from '@playwright/test';
import { writeWorldFile } from '@onlyworlds/sdk';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:5173';
const which = ['firefox', 'webkit'].includes(process.argv[3]) ? process.argv[3] : 'chromium';
const engine = { chromium, firefox, webkit }[which];
const W = '77777777-7777-7777-8777-777777777777';
const id = (n) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ADA = id(1), BRAM = id(2), CATO = id(3), GONE = id(98);
// Images nested thousands deep: the renderer threw on them before the SDK's 4.269.0, and the page that drew it stopped.
const DEEP = 12000;
const nested = '!['.repeat(DEEP) + 'far down' + '](https://evil.example/n)'.repeat(DEEP);
const description = [
  '# Early years',
  '',
  'A **harbour** pilot, *scarred*,',
  'and stubborn.',
  '',
  `- sails with [Bram](ow://character/${BRAM})`,
  `- fears [the other](ow://character/${GONE})`,
  '',
  '| boat | crew |',
  '|---|---|',
  '| Gull | 3 |',
  '',
  '<script>window.__ran = 1</script> <b>raw</b> ![her face](https://evil.example/face.png)',
  '',
  'Also [](https://evil.example/rope).',
].join('\n');

const enc = new TextEncoder();
const f = (path, body) => ({ path, data: enc.encode(JSON.stringify(body)) });
const parts = [
  f('world.json', { id: W, name: 'Drawn world' }),
  f('elements/character/a.json', { id: ADA, name: 'Ada Vane', description, background: 'Born at *sea*.' }),
  f('elements/character/b.json', { id: BRAM, name: 'Bram Holt', description: 'Keeps the lighthouse.' }),
  f('elements/character/c.json', { id: CATO, name: 'Cato Reed', description: nested, background: 'Born *inland*.' }),
];
const dir = mkdtempSync(join(tmpdir(), 'll-md-'));
const file = join(dir, 'drawn.owworld');
writeFileSync(file, writeWorldFile(parts, 'drawn'));

let fails = 0;
const check = (name, ok, got = '') => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${which} ${name}${ok ? '' : `  (${got})`}`); };

const browser = await engine.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const away = [];
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(base).origin) away.push(u.href); });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(`${base}/#/`);
await page.setInputFiles('input[type=file][accept]', file);
await page.waitForSelector('.tally');
await page.click('a[href$="view=list"]');
await page.waitForSelector('.cards');
await page.click('.cards a:has-text("Ada Vane")');
await page.waitForSelector('.eview');
const d = page.locator('.edesc');
const read = await d.evaluate((n) => ({
  tag: n.tagName, h: n.querySelector('h1,h2,h3,h4,h5,h6')?.textContent ?? null, strong: n.querySelector('strong')?.textContent ?? null,
  em: n.querySelector('em')?.textContent ?? null, lis: [...n.querySelectorAll('li')].map((l) => l.textContent),
  cells: [...n.querySelectorAll('td')].map((c) => c.textContent), links: [...n.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href'), a.title]),
  scripts: n.querySelectorAll('script').length, imgs: n.querySelectorAll('img').length, bold: n.querySelectorAll('b').length,
  text: n.innerText, ws: n.querySelector('p') ? getComputedStyle(n.querySelector('p')).whiteSpace : null,
}));
check('the description is drawn', read.h === 'Early years' && read.strong === 'harbour' && read.em === 'scarred', JSON.stringify(read));
check('a line break inside a paragraph is kept', read.ws === 'pre-wrap' && /scarred,\nand stubborn\./.test(read.text), JSON.stringify([read.ws, read.text.slice(0, 80)]));
check('a list and a table', read.lis.length === 2 && read.cells.join('|') === 'Gull|3', JSON.stringify(read));
const bram = read.links.find((l) => l[0] === 'Bram');
check('a link to an element the file holds leads to its page here, its name in the title', !!bram && bram[1]?.endsWith(BRAM) && bram[2] === 'Bram Holt', JSON.stringify(read.links));
check('a link to an element the file does not hold is its label as text', read.lis[1] === 'fears the other' && !read.links.some((l) => l[0] === 'the other'), JSON.stringify(read.lis));
check('raw HTML stays text, and the picture is its alt text as a link', read.scripts === 0 && read.imgs === 0 && read.bold === 0 && read.text.includes('<script>') && read.links.some((l) => l[0] === 'her face'), JSON.stringify(read));
// A web link with no words reads as its address (the SDK's rule since 4.264.0), never an empty link.
const bare = read.links.find((l) => l[1] === 'https://evil.example/rope');
check('a web link with no words reads as its address', !!bare && bare[0] === 'https://evil.example/rope', JSON.stringify(bare));
check('the script never ran', (await page.evaluate(() => window.__ran)) === undefined);
const bg = await page.locator('.frow', { hasText: 'Background' }).locator('dd').innerHTML();
check('another text field is drawn too', bg.includes('<em>sea</em>'), bg);
await page.screenshot({ path: `walk/out-markdown-${which}.png`, fullPage: true });
await page.click('.edesc a:has-text("Bram")');
await page.waitForSelector('.ename:has-text("Bram Holt")', { timeout: 5000 }).catch(() => {});
check('pressing the link opens Bram here', (await page.textContent('.ename')).includes('Bram Holt'), await page.textContent('.ename'));
await page.evaluate((to) => { location.hash = to; }, bram[1].replace(BRAM, CATO));
await page.waitForSelector('.ename:has-text("Cato Reed")', { timeout: 5000 }).catch(() => {});
const deep = await page.evaluate(() => ({
  name: document.querySelector('.ename')?.textContent ?? '', desc: document.querySelector('.edesc')?.textContent.length ?? 0,
  em: [...document.querySelectorAll('.frow em')].map((n) => n.textContent).join('|'),
}));
check('a text with images nested thousands deep is drawn, and the page around it stands', deep.name.includes('Cato Reed') && deep.desc > 0 && deep.em === 'inland', JSON.stringify(deep));
check('nothing asked of another host', away.length === 0, away.join(' '));
check('no page error', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exit(fails ? 1 : 0);
