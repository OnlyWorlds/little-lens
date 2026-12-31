/**
 * What links to an element, by the field that says so: "Born here" for the Characters whose Birthplace it is. A link is
 * written on one side only, so an element's own fields never tell this.
 */

import { ELEMENT_TYPES, FIELD_SCHEMA, fieldLabel, getElementLabel, type ElementType } from '@onlyworlds/sdk';
import type { Element, WorldGraph } from './graph';

export interface LinkedFrom {
  type: ElementType;
  field: string;
  words: string;
  /** Each once, by name. */
  elements: Element[];
}

/**
 * The few fields a plain phrase says exactly, by the standard's own description of each. Most say less than they seem to
 * (an Event's Characters may only know about it), so every other one is named as the field it is.
 */
const PLAIN: Record<string, string> = {
  'character.birthplace': 'Born here',
  'character.location': 'Characters here now',
  'creature.location': 'Creatures here',
  'object.location': 'Objects here',
  'location.parent_location': 'Locations within it',
  'narrative.parent_narrative': 'Narratives within it',
  'narrative.protagonist': 'Protagonist of',
  'narrative.antagonist': 'Antagonist of',
  'narrative.narrator': 'Narrator of',
  'collective.characters': 'Member of',
  'title.holders': 'Holds',
};

/** "Born here", else "Events, in their Locations" for a list and "Relations, as their Actor" for a single link. */
export function linkedWords(type: ElementType, field: string): string {
  const plain = PLAIN[`${type}.${field}`];
  if (plain) return plain;
  const info = (FIELD_SCHEMA[type] as Record<string, { type: string }>)[field];
  return `${getElementLabel(type)}, ${info?.type === 'single_link' ? 'as' : 'in'} their ${fieldLabel(field.replace(/^x_/, ''))}`;
}

const nameOf = (e: Element): string => (typeof e.name === 'string' ? e.name : '');

/** The groups, the largest first, then in the schema's order. An element that names it in two fields stands in both. */
export function linkedFrom(g: WorldGraph, id: string): LinkedFrom[] {
  const groups = new Map<string, { type: ElementType; field: string; ids: Set<string> }>();
  for (const e of g.edges) {
    if (e.target !== id || e.source === id) continue;
    const { type } = g.byId.get(e.source)!;
    const key = `${type}.${e.field}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { type, field: e.field, ids: new Set() }));
    group.ids.add(e.source);
  }
  const place = (x: { type: ElementType; field: string }): number => ELEMENT_TYPES.indexOf(x.type) * 1000 + Object.keys(FIELD_SCHEMA[x.type]).indexOf(x.field);
  return [...groups.values()]
    .sort((a, b) => b.ids.size - a.ids.size || place(a) - place(b))
    .map(({ type, field, ids }) => ({
      type, field, words: linkedWords(type, field),
      elements: [...ids].map((i) => g.byId.get(i)!).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en') || (a.id < b.id ? -1 : 1)),
    }));
}
