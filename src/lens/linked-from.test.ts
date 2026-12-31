import { describe, expect, it } from 'vitest';
import { ELEMENT_TYPES } from '@onlyworlds/sdk';
import { buildGraph, linkFieldsOf, type Element } from './graph';
import { linkedFrom, linkedWords } from './linked-from';

const id = (n: number): string => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const GELA = id(1);
const el = (n: number, type: string, name: string, more: Record<string, unknown> = {}): Element => ({ id: id(n), type, name, ...more }) as unknown as Element;
const said = (els: Element[], at = GELA) => linkedFrom(buildGraph(els), at).map((g) => [g.words, g.elements.map((e) => e.name)]);

describe('what links to an element', () => {
  it('stands by the field that says so, the largest group first, each name once and in order', () => {
    expect(said([
      el(1, 'location', 'Gela', { rival: id(1) }),
      el(2, 'character', 'Gelon', { birthplace: GELA, location: GELA }),
      el(3, 'character', 'Ainesidemos', { birthplace: GELA }),
      el(4, 'event', 'The founding', { locations: [GELA, GELA] }),
      el(5, 'location', 'The acropolis', { parent_location: GELA }),
      el(6, 'character', 'Theron', { birthplace: id(7) }),
      el(7, 'location', 'Akragas'),
    ])).toEqual([
      ['Born here', ['Ainesidemos', 'Gelon']],
      ['Characters here now', ['Gelon']],
      ['Events, in their Locations', ['The founding']],
      ['Locations within it', ['The acropolis']],
    ]);
  });

  it('leaves out what the page leaves out, and what it links to itself', () => {
    expect(said([el(1, 'location', 'Gela'), el(2, 'character', 'A spy', { birthplace: GELA, hidden: true })])).toEqual([]);
    expect(said([el(1, 'character', 'Gelon', { birthplace: id(2) }), el(2, 'location', 'Gela')], id(1))).toEqual([]);
  });

  it('an element with no name still stands there', () => {
    expect(linkedFrom(buildGraph([el(1, 'location', 'Gela'), { id: id(2), type: 'character', birthplace: GELA } as unknown as Element]), GELA)[0].elements).toHaveLength(1);
  });

  it('every link field of every type has words of its own within its type', () => {
    for (const type of ELEMENT_TYPES) {
      const words = linkFieldsOf(type).map(([f]) => linkedWords(type, f));
      expect(new Set(words).size, type).toBe(words.length);
      for (const w of words) expect(w).not.toMatch(/undefined|_/);
    }
    expect(linkedWords('relation', 'actor')).toBe('Relations, as their Actor');
    expect(linkedWords('narrative', 'x_lens_leads_to')).toBe('Narratives, in their Lens leads to');
  });
});
