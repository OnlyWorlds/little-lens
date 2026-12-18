import { describe, expect, it } from 'vitest';
import { buildGraph, degrees, type Element } from './graph';
import { fitted, layOut, settleInput, type Settled } from './layout';
import { settle, ticksFor } from './settle';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const el = (n: number, type: string, extra: Record<string, unknown> = {}): Element => ({ id: id(n), type, name: `E${n}`, ...extra }) as Element;

// A ring of Characters, each a friend of the next, one Location two of them stand in, and two nobody links to.
const ring = (count: number) => [
  ...Array.from({ length: count }, (_, i) => el(i + 1, 'character', { friends: [id(((i + 1) % count) + 1)], ...(i < 2 ? { location: id(900) } : {}) })),
  el(900, 'location'),
  el(901, 'object'),
  el(902, 'object'),
];

describe('ticksFor', () => {
  it('gives a small world every round, a large one fewer, never below the least', () => {
    expect(ticksFor(10)).toBe(300);
    expect(ticksFor(1500)).toBe(300);
    expect(ticksFor(3000)).toBe(150);
    expect(ticksFor(8904)).toBe(100);
  });
});

describe('the layout', () => {
  const g = buildGraph(ring(12));
  const d = degrees(g);

  it('places every element once, inside the frame, those with no links on its edge', () => {
    const { placed } = layOut(g, d, 800, 480);
    expect([...placed.keys()].sort()).toEqual(g.nodes.map((n) => n.id).sort());
    for (const p of placed.values()) {
      expect(p.x).toBeGreaterThanOrEqual(24 - 1e-6);
      expect(p.x).toBeLessThanOrEqual(776 + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(24 - 1e-6);
      expect(p.y).toBeLessThanOrEqual(456 + 1e-6);
    }
    expect([...placed.values()].filter((p) => p.loose).map((p) => p.id).sort()).toEqual([id(901), id(902)]);
  });

  it('settles the same way each time, and says how far along it is', () => {
    const { input } = settleInput(g, d, 800, 480);
    const parts: number[] = [];
    const first = settle(input, (done) => parts.push(done));
    expect([...settle(input)]).toEqual([...first]);
    expect(parts[parts.length - 1]).toBe(1);
    expect(parts).toEqual([...parts].sort((a, b) => a - b));
  });

  it('fits a kept web to another frame with no new layout: the same shape, at the frame\'s scale', () => {
    const { input, loose } = settleInput(g, d, 800, 480);
    const kept: Settled = { ids: input.ids, at: settle(input), loose };
    const wide = fitted(kept, 800, 480);
    const small = fitted(kept, 400, 240);
    expect(small.scale).toBeLessThan(wide.scale);
    const span = (f: typeof wide) => f.placed.get(id(1))!.x - f.placed.get(id(5))!.x;
    expect(span(small) / span(wide)).toBeCloseTo(small.scale / wide.scale, 6);
  });

  it('answers a web of loose elements alone', () => {
    const only = buildGraph([el(1, 'object'), el(2, 'object')]);
    const f = layOut(only, degrees(only), 800, 480);
    expect(f.placed.size).toBe(2);
    expect(f.scale).toBe(1);
  });
});
