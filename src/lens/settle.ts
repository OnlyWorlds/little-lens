/**
 * The force layout itself, on plain numbers: no graph, no page, so a worker runs it as it stands
 * (`settle-worker.ts`) and a small world runs it in place. The same input always settles the same way.
 */

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force';

export interface SettleInput {
  /** The linked elements' ids, in the graph's order: each one's first place is hashed from its id. */
  ids: string[];
  /** Each one's pull: the quarter its colour group is drawn toward, a point in the unit square, x then y. */
  pulls: Float64Array;
  /** The links, as pairs of places in `ids`. */
  links: Uint32Array;
  width: number;
  height: number;
}

/** FNV-1a over the id: a stable number in [0, 1). */
export function unitHash(s: string, salt = 0): number {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 0x100000000;
}

/** d3's own linear congruential source, seeded the same each run. */
function lcg(seed = 1): () => number {
  let s = seed;
  return () => (s = (1664525 * s + 1013904223) % 4294967296) / 4294967296;
}

const FULL_TICKS = 300;
const FULL_UP_TO = 1500;
const LEAST_TICKS = 100;

/** How many rounds a world of this size gets: a round costs more the larger it is, and past a point they change little. */
export function ticksFor(count: number): number {
  return count <= FULL_UP_TO ? FULL_TICKS : Math.max(LEAST_TICKS, Math.round((FULL_TICKS * FULL_UP_TO) / count));
}

type Node = SimulationNodeDatum & { at: number };

/** The places the elements settle in, x then y for each, in the layout's own units. `onPart` hears how far along it is, 0 to 1. */
export function settle(input: SettleInput, onPart?: (done: number) => void): Float64Array {
  const { ids, pulls, links, width: w, height: h } = input;
  const nodes: Node[] = ids.map((id, at) => ({ at, x: unitHash(id, 1) * w, y: unitHash(id, 2) * h }));
  const pairs: Array<{ source: number; target: number }> = [];
  for (let i = 0; i < links.length; i += 2) pairs.push({ source: links[i], target: links[i + 1] });
  const ticks = ticksFor(nodes.length);
  const sim = forceSimulation(nodes)
    .force('link', forceLink<Node, { source: number; target: number }>(pairs).distance(36).strength(0.25))
    .force('charge', forceManyBody().strength(-38).distanceMax(Math.max(w, h) / 2))
    .force('x', forceX<Node>((d) => pulls[d.at * 2] * w).strength(0.06))
    .force('y', forceY<Node>((d) => pulls[d.at * 2 + 1] * h).strength(0.06))
    .force('collide', forceCollide(7))
    // A fixed random source, so a jiggle between two coincident points lands the same every time.
    .randomSource(lcg())
    .stop();
  // Cooled to rest in exactly that many rounds (d3's own rate is this one at 300).
  sim.alphaDecay(1 - Math.pow(sim.alphaMin(), 1 / ticks));
  for (let i = 0; i < ticks; i++) {
    sim.tick();
    if (onPart && i % 5 === 4) onPart((i + 1) / ticks);
  }
  const out = new Float64Array(nodes.length * 2);
  nodes.forEach((n, i) => {
    out[i * 2] = n.x!;
    out[i * 2 + 1] = n.y!;
  });
  return out;
}
