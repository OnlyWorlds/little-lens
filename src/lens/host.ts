/**
 * An app that holds this page can hand it the world the app has open: one object on `window`, put
 * there before this page's code runs. Found at the start, its world is the only one shown; not found,
 * the page is the web tool. The answer's shape is checked before anything is made of it, and its
 * files go the road a picked folder's go: what is inside them is a stranger's text there as here.
 */

import { MORE_THAN_ONE, readWorldFolder, type FileWorld } from './file-read';

/** One file of the world's folder: its path from that folder, with forward slashes. */
export interface HostFile {
  path: string;
  bytes: Uint8Array;
}

export type HostAnswer =
  /** `world` says which world it is, in the host's own word: another value is another world, whatever its name. */
  | { state: 'open'; world: string; name: string; stamp: string; files: HostFile[] }
  | { state: 'none' | 'gone' | 'unreadable' };

export interface OwHost {
  world(): Promise<HostAnswer>;
  /** Called back when the world may have changed since the last answer. */
  onLook(cb: () => void): void;
}

/** What the page shows of an answer: the world, or one line in its place. */
export type HostRead = { state: 'open'; world: string; file: FileWorld } | { state: 'said'; line: string };

export const HOST_OPENING = 'Opening…';
export const HOST_NONE = 'No folder is open. Open one in Atlas, then come back.';
export const HOST_GONE = "This folder can't be reached. It may have been moved, or its drive is unplugged.";
export const HOST_UNREADABLE = "This folder's world.json can't be read, so the world can't be opened.";

export function findHost(on: unknown): OwHost | null {
  const host = (on as { owHost?: Partial<OwHost> | null }).owHost;
  return host && typeof host.world === 'function' && typeof host.onLook === 'function' ? (host as OwHost) : null;
}

const said = (line: string): HostRead => ({ state: 'said', line });

/** The host's answer, read. It never throws: a host that fails to answer is a folder that cannot be reached. */
export async function readHost(host: OwHost): Promise<HostRead> {
  let a: { state?: unknown; world?: unknown; files?: unknown } | null;
  try {
    a = (await host.world()) as typeof a;
  } catch (e) {
    console.warn('[little-lens] the host did not answer', e);
    return said(HOST_GONE);
  }
  if (a?.state === 'none') return said(HOST_NONE);
  if (a?.state === 'gone') return said(HOST_GONE);
  if (a?.state !== 'open' || typeof a.world !== 'string' || !Array.isArray(a.files)) return said(HOST_UNREADABLE);
  const files = (a.files as (Partial<HostFile> | null)[]).filter((f): f is Partial<HostFile> & { path: string } => typeof f?.path === 'string');
  // Asked here, by the whole path: the folder reader would look for a world one folder down.
  if (!files.some((f) => f.path === 'world.json')) return said(HOST_GONE);
  try {
    // A file whose bytes are none is read as an empty one, so the world's line counts it as not read.
    const file = await readWorldFolder(files.map((f) => ({ path: f.path, bytes: async () => (f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array()) })));
    return { state: 'open', world: a.world, file };
  } catch (e) {
    console.warn('[little-lens] the host handed a world that did not open', e);
    return said(e instanceof Error && e.message === MORE_THAN_ONE ? MORE_THAN_ONE : HOST_UNREADABLE);
  }
}

/**
 * Reads the host's world now and each time it says to look, and shows only the newest read's answer:
 * a slower earlier one is dropped, however late it lands. `ready` is waited for before an answer is
 * shown (a press in flight), and the answer must still be the newest after it.
 */
export function followHost(host: OwHost, show: (read: HostRead) => void, ready: () => Promise<void>): void {
  let newest = 0;
  const look = async () => {
    const mine = ++newest;
    const read = await readHost(host);
    await ready();
    if (mine === newest) show(read);
  };
  host.onLook(() => void look());
  void look();
}
