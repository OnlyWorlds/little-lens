import { describe, expect, it } from 'vitest';
import { nearest, panBy, toFrame, WHOLE, zoomAt, type Camera } from './camera';

const f = { w: 1000, h: 600 };

describe("the web's camera", () => {
  it('draws the whole web where it was laid out', () => {
    expect(toFrame(WHOLE, f, 0, 0)).toEqual([0, 0]);
    expect(toFrame(WHOLE, f, 1000, 600)).toEqual([1000, 600]);
    expect(toFrame(WHOLE, f, 137, 412)).toEqual([137, 412]);
  });

  it('keeps the point under the pointer where it is, in and out', () => {
    let c: Camera = WHOLE;
    for (const factor of [1.5, 2, 1.1, 0.8]) {
      c = zoomAt(c, f, 300, 200, factor, 40);
      const [x, y] = toFrame(c, f, 300, 200);
      expect(x).toBeCloseTo(300, 6);
      expect(y).toBeCloseTo(200, 6);
    }
    expect(c.near).toBeCloseTo(2.64, 6);
  });

  it('stops at the whole web and at the nearest', () => {
    expect(zoomAt(WHOLE, f, 10, 10, 0.2, 40)).toEqual(WHOLE);
    expect(zoomAt(WHOLE, f, 500, 300, 1000, 40).near).toBe(40);
    expect(zoomAt({ near: 8, x: 0.1, y: 0.9 }, f, 900, 50, 0.001, 40)).toEqual(WHOLE);
  });

  it('moves with the hand and never leaves the drawing', () => {
    expect(panBy(WHOLE, f, 200, -90)).toEqual(WHOLE);
    const c = zoomAt(WHOLE, f, 500, 300, 4, 40);
    const [x0, y0] = toFrame(c, f, 500, 300);
    const [x1, y1] = toFrame(panBy(c, f, 60, -25), f, 500, 300);
    expect(x1 - x0).toBeCloseTo(60, 6);
    expect(y1 - y0).toBeCloseTo(-25, 6);
    const [cx, cy] = toFrame(panBy(c, f, 1e6, 1e6), f, 0, 0);
    expect(cx).toBeCloseTo(0, 6);
    expect(cy).toBeCloseTo(0, 6);
  });

  it('comes nearer the smaller the world had to be drawn', () => {
    expect(nearest(1)).toBe(6);
    expect(nearest(0.1)).toBeCloseTo(40, 6);
  });
});
