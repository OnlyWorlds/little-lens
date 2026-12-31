/**
 * An element: its sheet on the left (the fields in the schema's sections, links as chips that
 * open the element they name) and its neighbourhood on the right, one ring: what it links to
 * drawn solid, what links to it dashed, the twelve most linked of them named; under it, by name and by
 * the field that says so, all that links to it.
 */

import { ELEMENT_SECTIONS, FIELD_SCHEMA, cardFields, fieldLabel, type ElementType, type WorldCalendar } from '@onlyworlds/sdk';
import { idsIn, isKnownOfStub, neighbourhood, type Element, type WorldGraph } from '../lens/graph';
import { linkedFrom } from '../lens/linked-from';
import { h, svg, typeIcon, owMark, inkOf, singularWord } from './dom';
import { drawnBlock, drawsField, type DrawLinks } from './markdown';

export const NAMED_AROUND = 12;
const PICTURE_HOST = 'media.onlyworlds.com';

export interface ElementViewOptions {
  graph: WorldGraph;
  degree: Map<string, number>;
  element: Element;
  hrefOf: (id: string) => string;
  /** Whether a picture from our own host may load (a public world); a file's never do. */
  pictures: boolean;
  /** The world's speaking calendar, as the Time view reads it; a date field says its step in it. */
  calendar?: WorldCalendar | null;
  /** The World's `time_basic_unit`, said with a date's step when no calendar speaks. */
  unit?: string | null;
  /** The page runs in an app beside Atlas, on the folder open there: two lines say so. */
  hosted?: boolean;
}

/**
 * A number field's words by the SDK's card rule, one rule for every reader: a whole number in a
 * date field speaks the world's calendar, else its unit and the step, else the step; any other
 * number as it is.
 */
export function valueWords(el: Element, calendar: WorldCalendar | null, unit: string | null): Map<string, string> {
  const rows = cardFields({ type: el.type, body: el as unknown as Record<string, unknown>, held: () => null, names: undefined, calendar, unit });
  return new Map(rows.filter((r) => r.kind === 'value').map((r) => [r.field, r.text]));
}

function textOf(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() === '' ? null : v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
}

/** A picture only from our own host; any other host is named and never asked for. */
export function picture(url: unknown, load: boolean, hosted: boolean): HTMLElement | null {
  if (typeof url !== 'string' || url.trim() === '') return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (hosted) return h('p', { class: 'pic-off' }, "Pictures aren't shown here yet.");
  if (!load) return h('p', { class: 'pic-off' }, `A picture at ${u.hostname || 'another address'}, not loaded from a file.`);
  if (u.protocol === 'https:' && u.hostname === PICTURE_HOST) {
    return h('img', { class: 'pic', src: u.href, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
  }
  return h('p', { class: 'pic-off' }, `A picture at ${u.hostname || 'another address'}, not loaded here.`);
}

function chip(g: WorldGraph, id: string, hrefOf: (id: string) => string): HTMLElement {
  const target = g.byId.get(id);
  if (!target) return h('span', { class: 'chip off', title: 'Not in this view' }, `…${id.slice(-8)}`);
  const a = h('a', { class: 'chip', href: hrefOf(id) }, typeIcon(target.type, 13), h('span', {}, target.name || 'Untitled'));
  a.style.setProperty('--ink', inkOf(target.type));
  return a;
}

/** The view's elements for a drawn text's links: an id this graph holds is a link to its page here. */
function linksOf(g: WorldGraph, hrefOf: (id: string) => string): DrawLinks {
  return {
    nameOf: (id) => {
      const t = g.byId.get(id);
      return t ? t.name || 'Untitled' : null;
    },
    hrefOf,
  };
}

function fieldRows(g: WorldGraph, el: Element, hrefOf: (id: string) => string, calendar: WorldCalendar | null, unit: string | null): HTMLElement[] {
  const schema = FIELD_SCHEMA[el.type] as Record<string, { type: string }>;
  const words = valueWords(el, calendar, unit);
  const rows: HTMLElement[] = [];
  const sections = [...ELEMENT_SECTIONS[el.type]].sort((a, b) => a.order - b.order);
  for (const s of sections) {
    for (const f of s.fields) {
      const kind = schema[f]?.type;
      if (kind === 'single_link' || kind === 'multi_link') {
        const ids = idsIn(el[f], kind === 'multi_link');
        if (ids.length === 0) continue;
        rows.push(h('div', { class: 'frow' }, h('dt', {}, fieldLabel(f)), h('dd', { class: 'chips' }, ...ids.map((id) => chip(g, id, hrefOf)))));
      } else {
        const t = textOf(el[f]);
        if (t === null) continue;
        const value = el[f];
        const drawn = typeof value === 'string' && drawsField(el.type, f) ? drawnBlock(value, linksOf(g, hrefOf), 'fval') : null;
        const said = typeof value === 'number' ? (words.get(f) ?? t) : t;
        rows.push(h('div', { class: 'frow' }, h('dt', {}, fieldLabel(f)), h('dd', {}, drawn ?? said)));
      }
    }
  }
  return rows;
}

/** A name around the ring at 14 px: its letters' width, and the gap between its dot and it. */
const LETTER = 7.6, DOT_GAP = 12, NAME_MAX = 22;

/** A ring name as drawn: at most NAME_MAX letters, and no more than fit between its dot and the drawing's edge. */
export function ringName(name: string, x: number, left: boolean, width: number): string {
  const room = Math.floor((left ? x - DOT_GAP : width - x - DOT_GAP) / LETTER);
  const most = Math.max(1, Math.min(NAME_MAX, room));
  return name.length > most ? `${name.slice(0, most - 1).trimEnd()}…` : name;
}

function radial(o: ElementViewOptions): SVGSVGElement {
  const { out, in: inn } = neighbourhood(o.graph, o.element.id);
  // Each neighbour once; one that both links and is linked is drawn solid.
  const outIds = new Set(out.map((e) => e.id));
  const ring = [...out, ...inn.filter((e) => !outIds.has(e.id))];
  const W = 700, H = 460, cx = W / 2, cy = H / 2, R = 200;
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'radial', role: 'img', 'aria-label': `What it links to: ${out.length}. What links to it: ${inn.length}.` });
  const angle = (i: number) => (i / Math.max(ring.length, 1)) * Math.PI * 2 - Math.PI / 2;
  // The most linked are named first, each only where its label clears the ones before it.
  const named = new Set<string>();
  const boxes: Array<[number, number, number, number]> = [];
  const byLinks = ring.map((e, i) => ({ e, i })).sort((a, b) => (o.degree.get(b.e.id)! - o.degree.get(a.e.id)!) || (a.e.id < b.e.id ? -1 : 1));
  for (const { e, i } of byLinks) {
    if (named.size >= NAMED_AROUND) break;
    const t = angle(i);
    const x = cx + Math.cos(t) * R, y = cy + Math.sin(t) * R;
    const left = Math.cos(t) < -0.1;
    const w = ringName(e.name || 'Untitled', x, left, W).length * LETTER;
    const box: [number, number, number, number] = left ? [x - DOT_GAP - w, y - 10, x, y + 10] : [x, y - 10, x + DOT_GAP + w, y + 10];
    if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    boxes.push(box);
    named.add(e.id);
  }
  ring.forEach((e, i) => {
    const t = angle(i);
    const x = cx + Math.cos(t) * R;
    const y = cy + Math.sin(t) * R;
    const solid = outIds.has(e.id);
    s.append(svg('line', { x1: cx, y1: cy, x2: x, y2: y, class: solid ? 'r-out' : 'r-in' }));
    const a = svg('a', { href: o.hrefOf(e.id), class: 'r-node' });
    const title = svg('title');
    title.textContent = e.name || 'Untitled';
    a.append(title, svg('circle', { cx: x, cy: y, r: 7, fill: inkOf(e.type) }));
    if (named.has(e.id)) {
      const left = Math.cos(t) < -0.1;
      const label = svg('text', { x: x + (left ? -DOT_GAP : DOT_GAP), y: y + 4, 'text-anchor': left ? 'end' : 'start', class: 'r-label' });
      label.textContent = ringName(e.name || 'Untitled', x, left, W);
      a.append(label);
    }
    s.append(a);
  });
  s.append(svg('circle', { cx, cy, r: 16, fill: inkOf(o.element.type), class: 'r-self' }));
  return s;
}

/** A group longer than this shows so many, and a press shows the rest. */
export const NAMES_AT_FIRST = 12;

/** All that links to it, by name, under the field that says so. */
function linkedList(o: ElementViewOptions): HTMLElement | null {
  const groups = linkedFrom(o.graph, o.element.id);
  if (groups.length === 0) return null;
  return h('div', { class: 'linked' }, ...groups.map((g) => {
    const names = h('div', { class: 'chips' });
    const show = (els: Element[]): HTMLElement[] => els.map((e) => chip(o.graph, e.id, o.hrefOf));
    // One name behind a press would be a press for nothing.
    const all = g.elements.length <= NAMES_AT_FIRST + 1;
    names.append(...show(all ? g.elements : g.elements.slice(0, NAMES_AT_FIRST)));
    if (!all) {
      const more = h('button', { type: 'button', class: 'more', onclick: () => {
        const rest = show(g.elements.slice(NAMES_AT_FIRST));
        more.replaceWith(...rest);
        rest[0].focus({ preventScroll: true });
      } }, `Show all ${g.elements.length.toLocaleString('en')}`);
      names.append(more);
    }
    return h('section', {}, h('h3', {}, `${g.words} · ${g.elements.length.toLocaleString('en')}`), names);
  }));
}

export function elementView(o: ElementViewOptions): HTMLElement {
  const el = o.element;
  const { out, in: inn } = neighbourhood(o.graph, el.id);
  const kind = [singularWord(el.type as ElementType), textOf(el.supertype), textOf(el.subtype)].filter(Boolean).join(' · ');
  const outside = o.graph.outside.get(el.id) ?? 0;
  const left = h(
    'section',
    { class: 'panel sheet' },
    h('h1', { class: 'ename' }, owMark(30, 'OnlyWorlds'), h('span', {}, el.name || 'Untitled')),
    picture(el.image_url, o.pictures, !!o.hosted),
    isKnownOfStub(el) ? h('p', { class: 'note' }, 'Known of: only part of this element is known here. Its other fields are unknown, not empty.') : null,
    textOf(el.description)
      ? typeof el.description === 'string' && drawsField(el.type, 'description')
        ? drawnBlock(el.description, linksOf(o.graph, o.hrefOf), 'edesc')
        : h('p', { class: 'edesc' }, String(el.description))
      : null,
    h('dl', { class: 'fields' }, h('div', { class: 'frow' }, h('dt', {}, 'Type'), h('dd', { class: 'kind' }, typeIcon(el.type, 14), h('span', {}, kind))), ...fieldRows(o.graph, el, o.hrefOf, o.calendar ?? null, o.unit ?? null)),
    outside > 0 ? h('p', { class: 'note' }, `${outside} ${outside === 1 ? 'link goes' : 'links go'} to elements not shown here.`) : null,
    h('p', { class: 'note' }, `Little Lens only reads. To change this element, open it in ${o.hosted ? 'Atlas' : 'Atlas or Lantern'}.`),
  );
  const right = h(
    'section',
    { class: 'panel around' },
    ...(o.graph.aids.includes(el)
      ? // A reading aid is off the web, so it has no neighbourhood there; its own links are the fields beside it.
        [h('p', { class: 'empty' }, 'A reading aid: it says how to read this world, so the web leaves it out. What it links to is in its fields.')]
      : [
          h('h2', { class: 'cap' }, `What it links to · ${out.length}, and what links to it · ${inn.length}`),
          out.length + inn.length > 0 ? radial(o) : h('p', { class: 'empty' }, 'Nothing links to this element, and it links to nothing shown here.'),
          h('p', { class: 'key' }, 'Solid line: this element links to it · dashed line: it links to this element'),
          linkedList(o),
        ]),
  );
  return h('div', { class: 'eview' }, left, right);
}
