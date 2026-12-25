// The page inside an app that hands it a world: a planted `window.owHost` over the built page, served here under a
// policy that lets nothing out, and the same page with none, served as its own host serves it.
//   node walk/host-played.mjs [chromium|firefox|webkit]
//   DIST=<dir> walks another build; BEFORE=<dir> holds the page with no host against that build, page for page and
//   request for request.
// Cases: opening; the world changed under the person (list, filter, search, lens, an element, its scroll, the web's
// places, small and large); an element gone; a slower earlier answer; another world; a renamed one; none, gone,
// unreadable and an answer of no shape; Back, reload and stray addresses, which never reach the ways in.
import { chromium, firefox, webkit } from '@playwright/test';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { hostFor } from './host.mjs';

const which = ['firefox', 'webkit'].includes(process.argv[2]) ? process.argv[2] : 'chromium';
const engine = { chromium, firefox, webkit }[which];
const DIST = process.env.DIST ?? 'dist';
const APP_POLICY = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

/** A build on a port of its own: under the app's policy, or with the headers its web host adds. */
function serve(dir, app) {
  const headersFor = app ? () => ({ 'Content-Security-Policy': APP_POLICY, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }) : hostFor(dir).headersFor;
  return new Promise((done) => {
    const s = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      const full = join(dir, path === '/' ? 'index.html' : path);
      if (path.startsWith('/_') || !existsSync(full) || !statSync(full).isFile()) return res.writeHead(404).end();
      const { 'Strict-Transport-Security': _, ...headers } = headersFor(path);
      res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(full)] ?? 'application/octet-stream' }).end(readFileSync(full));
    });
    s.listen(0, '127.0.0.1', () => done({ base: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
  });
}

let checks = 0;
const fails = [];
/** Said as it comes, so a walk stopped halfway has still said what it saw. */
function fail(line) {
  fails.push(line);
  console.log(`  FAIL ${line}`);
}
function check(label, ok, detail = '') {
  checks++;
  if (!ok) fail(`${label}${detail === '' ? '' : `: ${detail}`}`);
}
const is = (label, got, want) => check(label, got === want, `${JSON.stringify(got)} for ${JSON.stringify(want)}`);

const id = (n) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const W = '11111111-1111-7111-8111-111111111111';
const EVIL = '<img src=x onerror=alert(1)>';
const LONG = Array.from({ length: 60 }, (_, i) => `Line ${i} of the log.`).join('\n\n');
/** The played folder, as `[path, body]`; `change` alters its elements by id before they are written. */
function world(name, change = {}, drop = []) {
  const els = [
    ['character', { id: id(1), name: 'Ada Vane', description: `A harbour pilot.\n\n${LONG}`, location: id(10), friends: [id(2), id(3), id(5)] }],
    ['character', { id: id(2), name: 'Bram Holt', description: 'Keeps the lighthouse.', friends: [id(1)] }],
    ['character', { id: id(3), name: 'Cleo Marsh', description: 'Sails at night.', location: id(10) }],
    ['character', { id: id(4), name: 'Dov Reed', description: 'Nobody knows him.' }],
    ['character', { id: id(5), name: EVIL, friends: [id(2)] }],
    ['location', { id: id(10), name: 'Saltmere', description: 'A harbour town.', image_url: 'https://evil.example/p.png' }],
    ['construct', { id: id(20), name: 'Around Bram', supertype: 'Lens', characters: [id(2)], x_lens: { depth: 0 } }],
  ];
  return [
    ['world.json', { id: W, name }],
    ...els.filter(([, e]) => !drop.includes(e.id)).map(([t, e]) => [`elements/${t}/${e.id}.json`, { ...e, ...change[e.id] }]),
  ];
}
const large = (word) => [
  ['world.json', { id: W, name: 'Large' }],
  ...Array.from({ length: 400 }, (_, i) => [`elements/character/${i}.json`, { id: id(1000 + i), name: `Person ${i}`, description: word, friends: [id(1000 + Math.floor(i / 7))] }]),
];
const open = (key, files, name = 'x') => ({ state: 'open', world: key, name, stamp: String(Math.random()), files });

const app = await serve(DIST, true);
const web = await serve(DIST, false);
const before = process.env.BEFORE ? await serve(process.env.BEFORE, false) : null;
const browser = await engine.launch();
const watchdog = setTimeout(() => {
  console.error(`host-played ${which}: watchdog, 200 s`);
  process.exit(2);
}, 200_000);

/** A page whose host answers what `host.next` says; `host.next` may be a promise, held as long as the walk likes. */
async function hosted(next, viewport = { width: 1200, height: 800 }) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(8000);
  const host = { next, asked: 0, ways: 0, errors: [] };
  page.on('pageerror', (e) => host.errors.push(String(e)));
  page.on('dialog', (d) => { host.errors.push(`dialog ${d.message()}`); d.dismiss(); });
  // WebKit says this of any <select> under a policy with no inline style, on a blank page too: its own, not this page's.
  const own = (m) => which === 'webkit' && m.text().startsWith('Refused to apply a stylesheet');
  page.on('console', (m) => { if (m.type() === 'error' && !own(m)) host.errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(app.base)) host.errors.push(`request to ${r.url()}`); });
  await page.exposeFunction('__ask', () => { host.asked++; return host.next; });
  await page.exposeFunction('__ways', () => { host.ways++; });
  await page.addInitScript(() => {
    const enc = new TextEncoder();
    window.owHost = {
      world: async () => {
        const a = await window.__ask();
        return a && Array.isArray(a.files) ? { ...a, files: a.files.map(([path, body]) => ({ path, bytes: body === null ? null : enc.encode(typeof body === 'string' ? body : JSON.stringify(body)) })) } : a;
      },
      onLook: (cb) => (window.__look = cb),
    };
    // The ways in, seen for as little as one frame.
    new MutationObserver(() => { if (document.querySelector('.ways, input[type=file]')) window.__ways(); }).observe(document, { childList: true, subtree: true });
    const Real = window.Worker;
    window.__workers = 0;
    window.Worker = class extends Real { constructor(...a) { super(...a); window.__workers++; } };
  });
  return { page, host, look: async (a) => { host.next = a; await page.evaluate(() => window.__look()); } };
}
const text = (page, sel) => page.textContent(sel).then((t) => t.trim());
const hash = (page) => new URL(page.url()).hash;
const seen = (page, sel, said) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [sel, said], { timeout: 8000 }).then(() => true, () => false);
const pixels = (page) => page.evaluate(() => document.querySelector('.webcanvas').toDataURL());
const quiet = (page) => page.waitForTimeout(400);

async function theWorld() {
  let land;
  const { page, host, look } = await hosted(new Promise((r) => (land = r)));
  await page.goto(`${app.base}/`);
  check('it starts on Opening…', await seen(page, 'main', 'Opening…'));
  is('and nothing else to press', await page.locator('a, button, input').count(), 0);
  is('at the world\'s first address', hash(page), '#/file');
  land(open('a', world('Salt Coast')));
  check('the world opens', await seen(page, '.tally', '7 elements · 8 links'), await text(page, 'main'));
  is('its line', await text(page, '.wsub'), 'from your folder');
  is('its name', await text(page, '.wname'), 'Salt Coast');
  is('the mark\'s words', await page.getAttribute('.brand', 'aria-label'), "Little Lens, this world's first page");
  is('the mark leads to the first page', await page.getAttribute('.brand', 'href'), '#/file');

  // The web: only words changed, a list turned round, and nothing drawn moves.
  await quiet(page);
  const drawn = await pixels(page);
  await look(open('a', world('Salt Coast', { [id(4)]: { description: 'Known now.' }, [id(1)]: { friends: [id(5), id(3), id(2)] } })));
  await quiet(page);
  is('the world was asked again', host.asked, 2);
  check('the web stands where it stood', (await pixels(page)) === drawn);

  // The list, a lens, a kind and a search, with the keyboard in the search.
  await page.click('.switch a:text-is("List")');
  await page.selectOption('select[aria-label="Lens"]', id(20));
  is('the lens keeps a part of the world', await text(page, '.tally'), '1 elements · 0 links');
  await page.click('.pill:has-text("characters")');
  await page.fill('input.search', 'the lighthouse');
  await page.evaluate(() => document.querySelector('input.search').setSelectionRange(4, 9));
  is('the list through all three', (await page.locator('.cname').allTextContents()).join('|'), 'Bram Holt');
  await look(open('a', world('Salt Coast', { [id(2)]: { name: 'Bram Holt the elder' } })));
  check('the list says the new name', await seen(page, '.cards', 'Bram Holt the elder'));
  is('the address stays', hash(page), '#/file?view=list');
  is('the lens stays', await page.inputValue('select[aria-label="Lens"]'), id(20));
  is('the kind stays', await page.locator('.pill.on').textContent().then((t) => t.split(' ')[0]), 'characters');
  is('the search, its keyboard and its caret stay', await page.evaluate(() => { const e = document.activeElement; return `${e.className} ${e.value} ${e.selectionStart}-${e.selectionEnd}`; }), 'search the lighthouse 4-9');
  await page.fill('input.search', '');

  // The lens itself changed, and no element or link of the world: the web through it is the one it now keeps.
  await page.click('.pill:has-text("all")');
  await page.click('.switch a:text-is("Web")');
  await page.waitForSelector('.webcanvas');
  await look(open('a', world('Salt Coast', { [id(20)]: { x_lens: { depth: 1 } } })));
  check('a changed lens keeps more', await seen(page, '.tally', '3 elements · 4 links'), await text(page, '.tally'));
  await quiet(page);
  const through = await pixels(page);
  await page.reload();
  await page.waitForSelector('.tally');
  await page.selectOption('select[aria-label="Lens"]', id(20));
  await quiet(page);
  check('and its web is drawn as a fresh one is', (await pixels(page)) === through);

  // An element, scrolled down.
  await page.goto(`${app.base}/#/file/e/${id(1)}`);
  await seen(page, '.ename', 'Ada Vane');
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForFunction(() => window.scrollY === 500);
  await look(open('a', world('Salt Coast', { [id(1)]: { name: 'Ada Vane, pilot' } })));
  check('the element says the new name', await seen(page, '.ename', 'Ada Vane, pilot'));
  is('on the same address', hash(page), `#/file/e/${id(1)}`);
  is('at the same scroll', await page.evaluate(() => window.scrollY), 500);
  is('the way to change it', await text(page, '.note:has-text("Little Lens only reads")'), 'Little Lens only reads. To change this element, open it in Atlas.');
  await page.goto(`${app.base}/#/file/e/${id(10)}`);
  await seen(page, '.ename', 'Saltmere');
  is('a picture\'s line', await text(page, '.pic-off'), "Pictures aren't shown here yet.");

  // A slower earlier answer, landing after a later one.
  let slow;
  const asked = host.asked;
  await look(new Promise((r) => (slow = r)));
  await look(open('a', world('Salt Coast', { [id(10)]: { name: 'Saltmere, later' } })));
  await seen(page, '.ename', 'Saltmere, later');
  is('both were asked', host.asked, asked + 2);
  slow(open('a', world('Salt Coast', { [id(10)]: { name: 'Saltmere, earlier' } })));
  await quiet(page);
  is('the later answer stays', await text(page, '.ename'), 'Saltmere, later');

  // An answer landing under a press waits for it: the press still opens what it was on.
  const chip = await page.locator('.brand').boundingBox();
  await page.mouse.move(chip.x + 5, chip.y + 5);
  await page.mouse.down();
  await look(open('a', world('Salt Coast', { [id(10)]: { name: 'Saltmere, again' } })));
  await quiet(page);
  is('nothing moves under a press', await text(page, '.ename'), 'Saltmere, later');
  await page.mouse.up();
  await page.waitForSelector('.tally');
  is('and the press lands', hash(page), '#/file');

  // The element the person stands on is gone; its name is a stranger's text.
  await page.goto(`${app.base}/#/file/e/${id(5)}`);
  await seen(page, '.ename', EVIL);
  await look(open('a', world('Salt Coast', {}, [id(5)])));
  check('the place says it is gone, by its name', await seen(page, 'main h1', `${EVIL} is no longer here`), await text(page, 'main'));
  is('no element is made of the name', await page.locator('img').count(), 0);
  is('on the same address still', hash(page), `#/file/e/${id(5)}`);
  await look(open('a', world('Salt Coast')));
  check('back in the folder, it is back on the page', await seen(page, '.ename', EVIL));
  await look(open('a', world('Salt Coast', {}, [id(5)])));
  await seen(page, 'main h1', 'is no longer here');
  await page.click("main a:text-is(\"Go to this world's first page\")");
  await page.waitForSelector('.tally');
  is('and leads to the first page', hash(page), '#/file');

  // A world renamed is the same world.
  await page.goto(`${app.base}/#/file/e/${id(2)}`);
  await seen(page, '.ename', 'Bram Holt');
  await look(open('a', world('Pepper Coast')));
  check('a renamed world says its name', await seen(page, '.wname', 'Pepper Coast'));
  is('with the person where they stood', hash(page), `#/file/e/${id(2)}`);

  // A reload asks again and comes back to the element; the lines, and the same world after one.
  let asks = host.asked;
  await page.reload();
  check('a reload comes back to the element', await seen(page, '.ename', 'Bram Holt'));
  is('by asking once', host.asked, asks + 1);
  for (const [state, line] of [
    ['none', 'No folder is open. Open one in Atlas, then come back.'],
    ['gone', "This folder can't be reached. It may have been moved, or its drive is unplugged."],
    ['unreadable', "This folder's world.json can't be read, so the world can't be opened."],
  ]) {
    await look({ state });
    check(`${state} is said`, await seen(page, 'main', line), await text(page, 'main'));
    is(`${state} is all that is said`, await text(page, '#app'), line);
    is(`${state} has nothing to press`, await page.locator('a, button, input').count(), 0);
    await page.goto(`${app.base}/#/`);
    await quiet(page);
    is(`${state} stays at any address`, await text(page, '#app'), line);
  }
  await look({ state: 'open', files: 7 });
  await quiet(page);
  is('an answer of no shape opens nothing', await text(page, '#app'), "This folder's world.json can't be read, so the world can't be opened.");
  await look(open('a', world('Pepper Coast')));
  check('and the world opens after it', await seen(page, '.tally', '7 elements'));

  // Another world of the same name: its first page, with nothing kept.
  await page.goto(`${app.base}/#/file?view=list`);
  await page.waitForSelector('.cards');
  await page.fill('input.search', 'Bram');
  await page.goto(`${app.base}/#/file/e/${id(1)}`);
  await seen(page, '.ename', 'Ada Vane');
  await page.evaluate(() => window.scrollTo(0, 400));
  await look(open('b', [['world.json', { id: W, name: 'Pepper Coast' }], [`elements/character/z.json`, { id: id(77), name: 'Zed' }]]));
  check('another world opens', await seen(page, '.tally', '1 elements'));
  is('at its first page', hash(page), '#/file');
  is('at its top', await page.evaluate(() => window.scrollY), 0);
  is('with no search kept', await page.inputValue('input.search'), '');

  // Addresses that are not this world's, and Back through everything above.
  for (const stray of ['#/', '', '#/std', `#/w/${W}`, `#/me/${W}`, `#/open/${W}`, '#/nonsense', '#/file/e/%', `#/file/e/${id(1)}`]) {
    await page.goto(`${app.base}/${stray}`);
    await quiet(page);
    check(`${stray || 'no hash'} is the world's first page`, hash(page) === '#/file' && (await page.locator('.tally').count()) === 1, `${page.url()} ${await text(page, '#app')}`);
  }
  asks = host.asked;
  // The start is the blank page the tab began on, or, where the browser keeps none, the first address: Back then moves nothing.
  const entry = () => page.evaluate(() => window.navigation?.currentEntry?.key ?? String(Math.random())).catch(() => '');
  let steps = 0, still = 0;
  while (page.url().startsWith(app.base) && steps++ < 60 && still < 3) {
    const at = await entry();
    if ((await page.goBack({ timeout: 5000 }).catch(() => null)) === null && !page.url().startsWith(app.base)) break;
    await page.waitForTimeout(60);
    still = (await entry()) === at ? still + 1 : 0;
  }
  check('Back walked to the start', (!page.url().startsWith(app.base) || still === 3) && steps > 8, `${steps} ${page.url()}`);
  await page.goto(`${app.base}/`);
  await page.waitForSelector('.tally');
  await page.reload();
  await page.waitForSelector('.tally');
  is('the ways in were never on the page', host.ways, 0);
  is('no error, and no request to anywhere else', host.errors.join(' | '), '');
  await page.close();
}

async function theLargeWorld() {
  const { page, host, look } = await hosted(open('l', large('one')));
  await page.goto(`${app.base}/`);
  await page.waitForSelector('.webzooms:not([hidden])', { timeout: 60_000 });
  await quiet(page);
  is('a large web settles in its worker', await page.evaluate(() => window.__workers), 1);
  await page.click('button[aria-label="Zoom in"]');
  await quiet(page);
  const drawn = await pixels(page);
  await look(open('l', large('two')));
  await quiet(page);
  await quiet(page);
  is('read again, it does not settle again', await page.evaluate(() => window.__workers), 1);
  check('and stands where it stood, as near as it was', (await pixels(page)) === drawn);
  is('it was asked twice', host.asked, 2);
  await look(open('l', [...large('two'), ['elements/character/new.json', { id: id(5000), name: 'New', friends: [id(1000)] }]]));
  check('one element more is drawn', await seen(page, '.tally', '401 elements'));
  await page.waitForSelector('.webzooms:not([hidden])', { timeout: 60_000 });
  is('and settles again', await page.evaluate(() => window.__workers), 2);
  is('large: no error, no request to anywhere else', host.errors.join(' | '), '');
  await page.close();
}

/** The page with no host: what it draws and asks for, at each of its ways in. */
async function withNone(base) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const out = [];
  const errors = [];
  let requests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const plain = (s) => s.replaceAll(base, '').replace(/-[\w-]{8}\.(js|css)/g, '-HASH.$1');
  page.on('request', (r) => requests.push(plain(r.url())));
  await page.route('https://www.onlyworlds.com/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  const keep = async (at) => {
    await quiet(page);
    out.push({ at, hash: hash(page), html: plain(await page.innerHTML('#app')), requests });
    requests = [];
  };
  const dir = join(mkdtempSync(join(tmpdir(), 'll-host-')), 'Salt Coast');
  for (const [path, body] of world('Salt Coast')) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify(body));
  }
  for (const at of ['', '#/std', '#/file', '#/nonsense', `#/w/${W}`, `#/open/${W}`, '#/']) {
    await page.goto(`${base}/${at}`);
    await keep(at || 'no hash');
  }
  await page.setInputFiles('input[webkitdirectory]', dir);
  await page.waitForSelector('.tally');
  await keep('a folder');
  await page.goto(`${base}/#/file/e/${id(10)}`);
  await keep('an element of it');
  await page.reload();
  await keep('a reload');
  const asks = await page.evaluate(() => 'owHost' in window);
  await page.close();
  return { out, errors, asks };
}

/** A folder that could not be listed and a file another program holds: what was there stays, or is said to be unread. */
async function partRead() {
  const all = world('Salt Coast');
  const without = (type) => all.filter(([path]) => !path.startsWith(`elements/${type}/`));
  const part = (files, unlisted) => ({ ...open('a', files), unlisted });
  const { page, host, look } = await hosted(open('a', all));
  await page.goto(`${app.base}/#/file/e/${id(1)}`);
  await seen(page, '.ename', 'Ada Vane');
  await look(part(without('character'), ['elements/character']));
  await quiet(page);
  check('part read: the element of an unlisted folder stays', (await page.locator('.ename').first().textContent({ timeout: 2000 }).catch(() => null))?.trim() === 'Ada Vane', (await text(page, 'main')).slice(0, 120));
  await page.goto(`${app.base}/#/file`);
  await page.waitForSelector('.tally');
  await look(open('a', all.map(([path, body]) => [path, path.includes(id(10)) ? null : body])));
  await quiet(page);
  is('part read: nothing of the world is missing', await text(page, '.tally'), '7 elements · 8 links');
  is('part read: and nothing is said to be', await page.locator('.leftout:has-text("could not be read")').count(), 0);
  await look(open('a', without('character')));
  check('part read: listed again without them, they are gone', await seen(page, '.tally', '2 elements'), await text(page, '.tally'));
  is('part read: no error', host.errors.join(' | '), '');
  await page.close();

  const first = await hosted(part(without('character'), ['elements/character', 'spatial/pin']));
  await first.page.goto(`${app.base}/`);
  await first.page.waitForSelector('.tally');
  is('part read: a first reading says the folder', (await first.page.locator('.leftout').allTextContents()).join('|'), '1 folder could not be read.');
  await first.look(part([['world.json', { id: W, name: 'Salt Coast' }]], ['elements']));
  await quiet(first.page);
  check('part read: what it had stays then too', (await text(first.page, '.tally')).startsWith('2 elements'), await text(first.page, '.tally'));
  await first.page.close();

  const empty = await hosted(part([['world.json', { id: W, name: 'Salt Coast' }]], ['elements']));
  await empty.page.goto(`${app.base}/`);
  check('part read: an empty reading does not say the world is empty', await seen(empty.page, '.empty', 'Nothing to draw in what could be read.'), await text(empty.page, 'main'));
  is('part read: no error on a first reading', [...first.host.errors, ...empty.host.errors].join(' | '), '');
  await empty.page.close();
}

async function noHost() {
  const { out, errors, asks } = await withNone(web.base);
  const page = (at) => out.find((o) => o.at === at);
  is('none: no host is on the page', asks, false);
  const ways = ['Open a world file', 'Open a world folder', 'Explore Moppetopia, a public world', 'Small worlds from the OnlyWorlds standard'];
  for (const at of ['no hash', '#/nonsense', '#/']) check(`none: ${at} is the ways in`, ways.every((w) => page(at).html.includes(w)), page(at).html.slice(0, 200));
  check('none: the mark leads to the ways in', page('#/std').html.includes('href="#/" aria-label="Little Lens, the ways in"'));
  check('none: a folder is opened from a file', page('a folder').html.includes('opened from a file'));
  check('none: the element\'s two lines are the web\'s', page('an element of it').html.includes('A picture at evil.example, not loaded from a file.') && page('an element of it').html.includes('open it in Atlas or Lantern.'));
  check('none: a reload forgets the folder', page('a reload').html.includes('Open the file again: Little Lens keeps nothing once the page closes.'));
  is('none: no error', errors.join(' | '), '');
  if (!before) return;
  const was = await withNone(before.base);
  for (const [i, o] of out.entries()) for (const part of ['hash', 'html', 'requests']) {
    check(`none, against the build before: ${o.at}, its ${part}`, JSON.stringify(o[part]) === JSON.stringify(was.out[i][part]), `${JSON.stringify(o[part]).slice(0, 300)} for ${JSON.stringify(was.out[i][part]).slice(0, 300)}`);
  }
}

for (const [name, run] of [['the world', theWorld], ['the large world', theLargeWorld], ['a part read', partRead], ['no host', noHost]]) {
  await run().catch((e) => fail(`${name} stopped: ${String(e.message).split('\n').slice(0, 3).join(' ')}`));
}
await browser.close();
for (const s of [app, web, before]) s?.close();
clearTimeout(watchdog);
console.log(`host-played ${which}: ${checks - fails.length} of ${checks} checks`);
process.exit(fails.length ? 1 : 0);
