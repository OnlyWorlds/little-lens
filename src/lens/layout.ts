/**
 * The world web's layout: a small force layout run to rest before the first paint, each kind
 * pulled toward its colour group's quarter, starting from positions hashed from each id, so the same set
 * always lands the same way. Elements with no links sit along the frame's edge, in id order.
 * Positions are the drawing's own, never the world's (the graph sheet's point 10).
 *
 * A large world settles in a worker, so the page answers while it does (`settleApart`): on the page's
 * own thread a world of 8,900 elements stopped it for 18 seconds at every visit. Where it settled is
 * then kept by the caller and only fitted again to a new frame (`fitted`).
 */

import { groupOf, GROUP_ORDER, type ElementGroup } from '@onlyworlds/sdk';
import { isKnownOfStub, type WorldGraph } from './graph';
import { settle, unitHash, type SettleInput } from './settle';
import type { SettleSaid } from './settle-worker';

export { unitHash };

export interface Placed {
  id: string;
  x: number;
  y: number;
  /** True for an element with no links, set along the edge. */
  loose: boolean;
}

/** Where a world's linked elements settled, in the layout's own units, and those with no links. */
export interface Settled {
  ids: string[];
  at: Float64Array;
  loose: string[];
}

export interface Fitted {
  placed: Map<string, Placed>;
  /** The frame's units to one of the layout's: below 1 where the world is larger than its frame. */
  scale: number;
}

/** The most linked elements a web settles in place (about a third of a second); a larger one goes to the worker. */
export const IN_PLACE = 300;

const MARGIN = 24;

/** Each colour group's quarter, as a point in the unit square. */
const QUARTER: Record<ElementGroup, [number, number]> = Object.fromEntries(
  GROUP_ORDER.map((f, i) => [f, [i % 2 === 0 ? 0.3 : 0.7, i < 2 ? 0.32 : 0.68]]),
) as Record<ElementGroup, [number, number]>;

const inner = (side: number): number => Math.max(side - 2 * MARGIN, 1);

/** What the layout needs of the graph, and the elements it leaves to the edge. */
export function settleInput(g: WorldGraph, degree: Map<string, number>, width: number, height: number): { input: SettleInput; loose: string[] } {
  // A known-of stub's links are unknown, never "none": it stays among the rest, not on the edge.
  const isLoose = (n: (typeof g.nodes)[number]) => (degree.get(n.id) ?? 0) === 0 && !isKnownOfStub(n);
  const linked = g.nodes.filter((n) => !isLoose(n));
  const place = new Map(linked.map((n, i) => [n.id, i]));
  const pairs: number[] = [];
  for (const e of g.edges) if (e.source !== e.target) pairs.push(place.get(e.source)!, place.get(e.target)!);
  return {
    input: {
      ids: linked.map((n) => n.id),
      pulls: Float64Array.from(linked.flatMap((n) => QUARTER[groupOf(n.type)])),
      links: Uint32Array.from(pairs),
      width: inner(width),
      height: inner(height),
    },
    loose: g.nodes.filter(isLoose).map((n) => n.id),
  };
}

/**
 * Settles in a worker. `onPart` hears how far along it is, 0 to 1. Where no worker runs (a browser or a
 * host that refuses one) it settles in place, as a small world does. The answer is a way to stop it,
 * after which neither callback is called.
 */
export function settleApart(input: SettleInput, onPart: (done: number) => void, onSettled: (at: Float64Array) => void): () => void {
  let over = false;
  let worker: Worker | null = null;
  const stop = () => {
    over = true;
    worker?.terminate();
  };
  const inPlace = () => {
    if (over) return;
    stop();
    onSettled(settle(input));
  };
  try {
    worker = new Worker(new URL('./settle-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<SettleSaid>) => {
      if (over) return;
      if ('done' in ev.data) return onPart(ev.data.done);
      stop();
      onSettled(ev.data.at);
    };
    worker.onerror = inPlace;
    worker.postMessage(input);
  } catch {
    // After this call returns, so the caller holds the way to stop it first.
    setTimeout(inPlace);
  }
  return stop;
}

/** Fits where a world settled into a width by height frame, inside its margin, keeping its proportions. */
export function fitted(s: Settled, width: number, height: number): Fitted {
  const placed = new Map<string, Placed>();
  const w = inner(width);
  const h = inner(height);
  let scale = 1;
  if (s.ids.length > 0) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < s.at.length; i += 2) {
      minX = Math.min(minX, s.at[i]);
      maxX = Math.max(maxX, s.at[i]);
      minY = Math.min(minY, s.at[i + 1]);
      maxY = Math.max(maxY, s.at[i + 1]);
    }
    // Room for the loose ones along the edge.
    const inset = s.loose.length > 0 ? 28 : 0;
    scale = Math.min((w - 2 * inset) / Math.max(maxX - minX, 1), (h - 2 * inset) / Math.max(maxY - minY, 1));
    const ox = MARGIN + inset + (w - 2 * inset - (maxX - minX) * scale) / 2;
    const oy = MARGIN + inset + (h - 2 * inset - (maxY - minY) * scale) / 2;
    s.ids.forEach((id, i) => placed.set(id, { id, x: ox + (s.at[i * 2] - minX) * scale, y: oy + (s.at[i * 2 + 1] - minY) * scale, loose: false }));
  }

  // The loose ones walk the frame's edge, clockwise from the top left.
  const per = 2 * (w + h);
  s.loose.forEach((id, i) => {
    const t = ((i + 0.5) / s.loose.length) * per;
    let x: number, y: number;
    if (t < w) [x, y] = [t, 0];
    else if (t < w + h) [x, y] = [w, t - w];
    else if (t < 2 * w + h) [x, y] = [w - (t - w - h), h];
    else [x, y] = [0, h - (t - 2 * w - h)];
    placed.set(id, { id, x: MARGIN + x, y: MARGIN + y, loose: true });
  });
  return { placed, scale };
}

/** Lays a small world out in place. */
export function layOut(g: WorldGraph, degree: Map<string, number>, width: number, height: number): Fitted {
  const { input, loose } = settleInput(g, degree, width, height);
  return fitted({ ids: input.ids, at: settle(input), loose }, width, height);
}
