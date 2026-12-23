import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MORE_THAN_ONE } from './file-read';
import { findHost, followHost, HOST_GONE, HOST_NONE, HOST_UNREADABLE, readHost, type HostRead, type OwHost } from './host';

const W = '0695db52-5433-7332-8000-db7fe10da375';
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const enc = new TextEncoder();
const file = (path: string, body: unknown) => ({ path, bytes: enc.encode(typeof body === 'string' ? body : JSON.stringify(body)) });
const open = (name: string, more: unknown[] = []) => ({ state: 'open', world: 'one', name, stamp: 's', files: [file('world.json', { id: W, name }), file('elements/character/a.json', { id: id(1), name: 'Ada' }), ...more] });
const answering = (answer: unknown): OwHost => ({ world: async () => answer as never, onLook() {} });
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
    const read = await readHost(answering(open('Saltmere')));
    expect(read).toMatchObject({ state: 'open', world: 'one', file: { id: W, name: 'Saltmere', unreadable: 0 } });
    expect(read.state === 'open' && read.file.elements.map((e) => e.name)).toEqual(['Ada']);
  });

  it('says each state in its own line', async () => {
    expect(await readHost(answering({ state: 'none' }))).toEqual({ state: 'said', line: HOST_NONE });
    expect(await readHost(answering({ state: 'gone' }))).toEqual({ state: 'said', line: HOST_GONE });
    expect(await readHost(answering({ state: 'unreadable' }))).toEqual({ state: 'said', line: HOST_UNREADABLE });
  });

  it('a host that throws or refuses is a folder that cannot be reached', async () => {
    expect(await readHost({ world: () => Promise.reject(new Error('no')), onLook() {} })).toEqual({ state: 'said', line: HOST_GONE });
    expect(await readHost({ world: () => { throw new Error('no'); }, onLook() {} })).toEqual({ state: 'said', line: HOST_GONE });
  });

  it('an answer of another shape opens nothing, and never throws', async () => {
    for (const odd of [undefined, null, 7, 'open', {}, { state: 'later' }, { state: 'open' }, { ...open('A'), world: undefined }, { ...open('A'), files: {} }]) {
      expect(await readHost(answering(odd))).toEqual({ state: 'said', line: HOST_UNREADABLE });
    }
  });

  it('a file with no bytes is counted as not read, and an entry with no path is passed over', async () => {
    const read = await readHost(answering(open('A', [{ path: 'elements/character/b.json', bytes: '{}' }, { path: 'elements/character/c.json' }, null, { bytes: enc.encode('{}') }])));
    expect(read).toMatchObject({ state: 'open', file: { unreadable: 2 } });
  });

  it('no world.json is a folder gone, even where one sits deeper; one that is no JSON is unreadable; two worlds are said', async () => {
    const files = [file('elements/character/world.json', { id: W }), file('elements/character/a.json', { id: id(1) })];
    expect(await readHost(answering({ ...open('A'), files }))).toEqual({ state: 'said', line: HOST_GONE });
    expect(await readHost(answering({ ...open('A'), files: [file('world.json', '{no')] }))).toEqual({ state: 'said', line: HOST_UNREADABLE });
    expect(await readHost(answering(open('A', [file('elements/other/world.json', { id: W })])))).toEqual({ state: 'said', line: MORE_THAN_ONE });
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
