/**
 * An app that holds this page can hand it the world the app has open: one object on `window`, put
 * there before this page's code runs. Found at the start, its world is the only one shown; not found,
 * the page is the web tool. The answer's shape is checked before anything is made of it, and its
 * files go the road a picked folder's go: what is inside them is a stranger's text there as here.
 */

import { MORE_THAN_ONE, readWorldFolder, type FileWorld } from './file-read';
import { isGraphType } from './graph';

/** One file of the world's folder: its path from that folder, with forward slashes. No bytes: another program holds it just now. */
export interface HostFile {
  path: string;
  bytes: Uint8Array | null;
}

export type HostAnswer =
  /**
   * `world` says which world it is, in the host's own word: another value is another world, whatever its name.
   * `unlisted`: folders that are there and could not be listed just now, so `files` may lack what is in them.
   */
  | { state: 'open'; world: string; name: string; stamp: string; files: HostFile[]; unlisted?: string[] }
  | { state: 'none' | 'gone' | 'unreadable' };

export interface OwHost {
  world(): Promise<HostAnswer>;
  /** Called back when the world may have changed since the last answer. */
  onLook(cb: () => void): void;
}

/** What the page shows of an answer: the world, with how many of its folders nothing is known of, or one line in its place. */
export type HostRead = { state: 'open'; world: string; file: FileWorld; unlisted: number } | { state: 'said'; line: string };

export const HOST_OPENING = 'Opening…';
export const HOST_NONE = 'No folder is open. Open one in Atlas, then come back.';
export const HOST_GONE = "This folder can't be reached. It may have been moved, or its drive is unplugged.";
export const HOST_UNREADABLE = "This folder's world.json can't be read, so the world can't be opened.";

export function findHost(on: unknown): OwHost | null {
  const host = (on as { owHost?: Partial<OwHost> | null }).owHost;
  return host && typeof host.world === 'function' && typeof host.onLook === 'function' ? (host as OwHost) : null;
}

const said = (line: string): HostRead => ({ state: 'said', line });

/** The files of a world as they were last read, by path. */
export interface HadFiles {
  world: string;
  bytes: ReadonlyMap<string, Uint8Array>;
}

/** Whether a folder the host names holds elements this page draws, as the count of unread files asks it of a file. */
const holdsElements = (path: string): boolean => path === 'elements' || (path.startsWith('elements/') && isGraphType(path.split('/')[1]!));

/**
 * The host's answer, read, and its files as the next answer may need them (null where it is no world's). It never
 * throws: a host that fails to answer is a folder that cannot be reached. `had`: a file named with no bytes is held
 * by another program and not gone, and one not named may be in a folder that could not be listed; each is read as it
 * last was in this world.
 */
export async function readHost(host: OwHost, had: HadFiles | null = null): Promise<{ read: HostRead; files: HadFiles | null }> {
  const none = (line: string) => ({ read: said(line), files: null });
  let a: { state?: unknown; world?: unknown; files?: unknown; unlisted?: unknown } | null;
  try {
    a = (await host.world()) as typeof a;
  } catch (e) {
    console.warn('[little-lens] the host did not answer', e);
    return none(HOST_GONE);
  }
  if (a?.state === 'none') return none(HOST_NONE);
  if (a?.state === 'gone') return none(HOST_GONE);
  if (a?.state !== 'open' || typeof a.world !== 'string' || !Array.isArray(a.files)) return none(HOST_UNREADABLE);
  const { world } = a;
  const last = had?.world === world ? had.bytes : null;
  const bytes = new Map<string, Uint8Array>();
  const named = new Set<string>();
  // One held and never read before is read as an empty one, so the world's line counts it as not read.
  const files = (a.files as (Partial<HostFile> | null)[]).flatMap((f) => {
    if (typeof f?.path !== 'string') return [];
    named.add(f.path);
    const got = f.bytes instanceof Uint8Array ? f.bytes : last?.get(f.path);
    if (got) bytes.set(f.path, got);
    return [{ path: f.path, bytes: got ?? new Uint8Array() }];
  });
  let unlisted = 0;
  for (const path of new Set(Array.isArray(a.unlisted) ? a.unlisted.filter((p): p is string => typeof p === 'string') : [])) {
    if (!holdsElements(path)) continue;
    const under = (file: string) => file.startsWith(`${path}/`);
    for (const [file, was] of last ?? []) {
      if (!under(file) || named.has(file)) continue;
      named.add(file);
      bytes.set(file, was);
      files.push({ path: file, bytes: was });
    }
    if (![...named].some(under)) unlisted++;
  }
  const answer = (read: HostRead) => ({ read, files: { world, bytes } });
  // Asked here, by the whole path: the folder reader would look for a world one folder down.
  if (!named.has('world.json')) return answer(said(HOST_GONE));
  try {
    const file = await readWorldFolder(files.map((f) => ({ path: f.path, bytes: async () => f.bytes })));
    return answer({ state: 'open', world, file, unlisted });
  } catch (e) {
    console.warn('[little-lens] the host handed a world that did not open', e);
    return answer(said(e instanceof Error && e.message === MORE_THAN_ONE ? MORE_THAN_ONE : HOST_UNREADABLE));
  }
}

/**
 * Reads the host's world now and each time it says to look, and shows only the newest read's answer:
 * a slower earlier one is dropped, however late it lands. `ready` is waited for before an answer is
 * shown (a press in flight), and the answer must still be the newest after it.
 */
export function followHost(host: OwHost, show: (read: HostRead) => void, ready: () => Promise<void>): void {
  let newest = 0;
  let had: HadFiles | null = null;
  const look = async () => {
    const mine = ++newest;
    const { read, files } = await readHost(host, had);
    if (mine !== newest) return;
    had = files;
    await ready();
    if (mine === newest) show(read);
  };
  host.onLook(() => void look());
  void look();
}
