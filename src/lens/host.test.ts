import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MORE_THAN_ONE } from './file-read';
import { findHost, followHost, HOST_GONE, HOST_NONE, HOST_UNREADABLE, readHost, type HostRead, type OwHost } from './host';

const W = '0695db52-5433-7332-8000-db7fe10da375';
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const enc = new TextEncoder();
const file = (path: string, body: unknown) => ({ path, bytes: enc.encode(typeof body === 'string' ? body : JSON.stringify(body)) });
const open = (name: string, more: unknown[] = []) => ({ state: 'open', world: 'one', name, stamp: 's', files: [file('world.json', { id: W, name }), file('elements/character/a.json', { id: id(1), name: 'Ada' }), ...more] });
const answering = (answer: unknown): OwHost => ({ world: async () => answer as never, onLook() {} });
const readOf = async (host: OwHost): Promise<HostRead> => (await readHost(host)).read;
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

describe('finding the host', () => {
  it('takes the object with both ways, and nothing else', () => {
    const host = { world: async () => ({ state: 'none' }), onLook() {} };
    expect(findHost({ owHost: host })).toBe(host);
    for (const none of [{}, { owHost: null }, { owHost: 'x' }, { owHost: {} }, { owHost: { world() {} } }, { owHost: { onLook() {} } }]) expect(findHost(none)).toBeNull();
  });
});

describe('reading its answer', () => {
  it('opens the world as a picked folder opens', async () => {
    const read = await readOf(answering(open('Saltmere')));
    expect(read).toMatchObject({ state: 'open', world: 'one', file: { id: W, name: 'Saltmere', unreadable: 0 } });
    expect(read.state === 'open' && read.file.elements.map((e) => e.name)).toEqual(['Ada']);
  });

  it('says each state in its own line', async () => {
    expect(await readOf(answering({ state: 'none' }))).toEqual({ state: 'said', line: HOST_NONE });
    expect(await readOf(answering({ state: 'gone' }))).toEqual({ state: 'said', line: HOST_GONE });
    expect(await readOf(answering({ state: 'unreadable' }))).toEqual({ state: 'said', line: HOST_UNREADABLE });
  });

  it('a host that throws or refuses is a folder that cannot be reached', async () => {
    expect(await readOf({ world: () => Promise.reject(new Error('no')), onLook() {} })).toEqual({ state: 'said', line: HOST_GONE });
    expect(await readOf({ world: () => { throw new Error('no'); }, onLook() {} })).toEqual({ state: 'said', line: HOST_GONE });
  });

  it('an answer of another shape opens nothing, and never throws', async () => {
    for (const odd of [undefined, null, 7, 'open', {}, { state: 'later' }, { state: 'open' }, { ...open('A'), world: undefined }, { ...open('A'), files: {} }]) {
      expect(await readOf(answering(odd))).toEqual({ state: 'said', line: HOST_UNREADABLE });
    }
  });

  it('a file with no bytes is counted as not read, and an entry with no path is passed over', async () => {
    const read = await readOf(answering(open('A', [{ path: 'elements/character/b.json', bytes: '{}' }, { path: 'elements/character/c.json' }, null, { bytes: enc.encode('{}') }])));
    expect(read).toMatchObject({ state: 'open', file: { unreadable: 2 } });
  });

  it('no world.json is a folder gone, even where one sits deeper; one that is no JSON is unreadable; two worlds are said', async () => {
    const files = [file('elements/character/world.json', { id: W }), file('elements/character/a.json', { id: id(1) })];
    expect(await readOf(answering({ ...open('A'), files }))).toEqual({ state: 'said', line: HOST_GONE });
    expect(await readOf(answering({ ...open('A'), files: [file('world.json', '{no')] }))).toEqual({ state: 'said', line: HOST_UNREADABLE });
    expect(await readOf(answering(open('A', [file('elements/other/world.json', { id: W })])))).toEqual({ state: 'said', line: MORE_THAN_ONE });
  });
});

describe('following the host', () => {
  /** A host whose answers land when the test says so. */
  function held() {
    const land: Array<(answer: unknown) => void> = [];
    let look = () => {};
    const host = { world: () => new Promise((r) => land.push(r)), onLook: (cb: () => void) => (look = cb) } as unknown as OwHost;
    return { host, land, look: () => look() };
  }
  const nameOf = (r: HostRead) => (r.state === 'open' ? r.file.name : r.line);

  it('reads at once, and again at each look', async () => {
    const { host, land, look } = held();
    const shown: string[] = [];
    followHost(host, (r) => shown.push(nameOf(r)), async () => {});
    land[0](open('First'));
    await settle();
    look();
    land[1](open('Second'));
    await settle();
    expect(shown).toEqual(['First', 'Second']);
  });

  it('a slower earlier answer never replaces a later one', async () => {
    const { host, land, look } = held();
    const shown: string[] = [];
    followHost(host, (r) => shown.push(nameOf(r)), async () => {});
    look();
    land[1](open('Later'));
    await settle();
    land[0](open('Earlier'));
    await settle();
    expect(shown).toEqual(['Later']);
  });

  it('an answer waiting for a press to land gives way to a newer look', async () => {
    const { host, land, look } = held();
    const shown: string[] = [];
    const presses: Array<() => void> = [];
    followHost(host, (r) => shown.push(nameOf(r)), () => new Promise((r) => presses.push(r)));
    land[0](open('First'));
    await settle();
    expect(shown).toEqual([]);
    look();
    presses[0]();
    await settle();
    expect(shown).toEqual([]);
    land[1](open('Second'));
    await settle();
    presses[1]();
    await settle();
    expect(shown).toEqual(['Second']);
  });
});

describe('a file another program holds, and a folder that could not be listed', () => {
  const CH = 'elements/character/a.json', LO = 'elements/location/s.json';
  const world = (files: Record<string, object | null>, unlisted?: unknown, key = 'one') => ({
    state: 'open', world: key, name: 'A', stamp: 's', ...(unlisted === undefined ? {} : { unlisted }),
    files: Object.entries({ 'world.json': { id: W, name: 'A' }, ...files }).map(([path, b]) => ({ path, bytes: b && enc.encode(JSON.stringify(b)) })),
  });
  const ADA = { id: id(1), name: 'Ada' }, SALT = { id: id(2), name: 'Saltmere' };
  /** What is shown after each answer: the elements' names, the files not read, the folders nothing is known of. */
  async function play(...answers: unknown[]) {
    const shown: unknown[] = [];
    let look = () => {}, next: unknown = answers[0];
    followHost({ world: async () => next as never, onLook: (cb) => (look = cb) }, (r) => void shown.push(r.state === 'open' ? [r.file.elements.map((e) => e.name).sort().join(), r.file.unreadable, r.unlisted] : r.line), async () => {});
    await settle();
    for (next of answers.slice(1)) { look(); await settle(); }
    return shown;
  }

  it('a held file stays as it last was, and is counted only when it was never read', async () => {
    expect(await play(world({ [CH]: ADA }), world({ [CH]: null }), world({ [CH]: { ...ADA, name: 'Ada Vane' } }))).toEqual([['Ada', 0, 0], ['Ada', 0, 0], ['Ada Vane', 0, 0]]);
    expect(await play(world({ [CH]: null }), world({ [CH]: ADA }))).toEqual([['', 1, 0], ['Ada', 0, 0]]);
  });

  it('what was in a folder that could not be listed stays, through a second look too, and goes once the folder is listed without it', async () => {
    const both = { [CH]: ADA, [LO]: SALT }, less = world({ [LO]: SALT }, ['elements/character']);
    expect(await play(world(both), less, less, world({ [LO]: SALT }))).toEqual([['Ada,Saltmere', 0, 0], ['Ada,Saltmere', 0, 0], ['Ada,Saltmere', 0, 0], ['Saltmere', 0, 0]]);
    expect(await play(world(both), world({}, ['elements']))).toEqual([['Ada,Saltmere', 0, 0], ['Ada,Saltmere', 0, 0]]);
  });

  it('what the answer names wins over what was kept', async () => {
    expect(await play(world({ [CH]: ADA }), world({ [CH]: { ...ADA, name: 'Ada Vane' } }, ['elements/character']))).toEqual([['Ada', 0, 0], ['Ada Vane', 0, 0]]);
  });

  it('with nothing kept there the folder is counted, once, and only where it holds elements this page draws', async () => {
    expect(await play(world({ [LO]: SALT }, ['elements/character', 'elements/character', 'spatial/pin', 'elements/pin', 'media', 7, null]))).toEqual([['Saltmere', 0, 1]]);
    for (const odd of ['elements/character', {}, 3, null]) expect(await play(world({ [LO]: SALT }, odd))).toEqual([['Saltmere', 0, 0]]);
  });

  it('nothing is kept from another world, nor over a folder whose name only begins the same', async () => {
    expect(await play(world({ [CH]: ADA }), world({}, ['elements/character'], 'two'))).toEqual([['Ada', 0, 0], ['', 0, 1]]);
    expect(await play(world({ [CH]: ADA, 'elements/characters.json': SALT }), world({}, ['elements/character']))).toEqual([expect.anything(), ['Ada', 0, 0]]);
  });
});
