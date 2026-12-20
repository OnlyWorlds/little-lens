import { describe, expect, it } from 'vitest';
import { formatStep } from '@onlyworlds/sdk';
import { ringName, valueWords } from './element-view';
import { readTime } from '../lens/time';
import type { Element } from '../lens/graph';

describe('a number field in the world\'s words', () => {
  const CAL = { version: 1, grain: 'day', bundles: { year: { steps: 360 } }, eras: [{ name: 'After Founding', abbrev: 'AF', start: 0 }] };
  const calEl = { id: '00000000-0000-7000-8000-000000000001', type: 'construct', name: 'The reckoning', supertype: 'calendar', atlas_calendar: CAL } as unknown as Element;
  const gela = { id: '00000000-0000-7000-8000-000000000002', type: 'location', name: 'Gela', founding_date: -688 * 360, elevation: 12000 } as unknown as Element;

  it('a date speaks the calendar the Time view reads, else the unit and the step, else the step; another number as it is', () => {
    const calendar = readTime({ calendarNamed: undefined }, [calEl, gela]).calendar;
    expect(calendar).not.toBeNull();
    const said = valueWords(gela, calendar, 'year');
    expect(said.get('founding_date')).toBe(formatStep(calendar!.config, -688 * 360));
    expect(said.get('founding_date')).not.toBe(String(-688 * 360));
    expect(said.get('elevation')).toBe('12000');
    const plain = { ...gela, founding_date: -688 } as unknown as Element;
    expect(valueWords(plain, null, 'year').get('founding_date')).toBe('year -688');
    expect(valueWords(plain, null, null).get('founding_date')).toBe('-688');
  });
});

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
