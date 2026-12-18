import { describe, expect, it } from 'vitest';
import { ringName } from './element-view';

describe('a name around the ring', () => {
  const W = 700;
  it('is whole where it fits, and never longer than the room between its dot and the edge', () => {
    expect(ringName('Gela', 550, false, W)).toBe('Gela');
    for (const name of ['The priesthood of the goddesses below at Gela', 'The hipparch\'s call for remounts']) {
      for (let x = 150; x <= 550; x += 25) {
        for (const left of [true, false]) {
          const drawn = ringName(name, x, left, W);
          expect(drawn.length).toBeLessThanOrEqual(22);
          expect(drawn.length * 7.6).toBeLessThanOrEqual(left ? x - 12 : W - x - 12);
          expect(drawn.endsWith('…')).toBe(true);
        }
      }
    }
  });
});
