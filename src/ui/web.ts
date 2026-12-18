/**
 * The world web on a canvas: every kept element once, laid out to rest before the first paint,
 * dot size by links, the most linked named where their labels do not collide. A filter (a kind,
 * a search) dims the rest in place; the layout never moves for it. A large world is laid out apart
 * from the page, a line saying how far along it is, and drawn smaller, so its dots do not cover it.
 */

import type { WorldGraph } from '../lens/graph';
import { fitted, IN_PLACE, layOut, settleApart, settleInput, type Placed, type Settled } from '../lens/layout';
import { h, inkOf } from './dom';

export const NAMED = 22;

export interface WebOptions {
  graph: WorldGraph;
  degree: Map<string, number>;
  /** Whether an element is lit; the rest are dimmed. */
  lit: (id: string) => boolean;
  onOpen: (id: string) => void;
  /** Where this same web settled before, when the page kept it. */
  settled?: Settled;
  /** A large web has settled: the page keeps it, so coming back draws at once. */
  onSettled: (s: Settled) => void;
}

export interface WebHandle {
  redraw(): void;
  destroy(): void;
}

/** The least a large web's dots shrink to, so each can still be seen and pressed. */
const LEAST_SHARE = 0.4;
/** A web of more links than this draws each fainter, so the lines stay lines. */
const FAINT_FROM = 4000;

export function mountWeb(host: HTMLElement, opts: WebOptions): WebHandle {
  const canvas = document.createElement('canvas');
  canvas.className = 'webcanvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `The world web: ${opts.graph.nodes.length} elements and ${opts.graph.edges.length} links. The List view names each one.`);
  const tip = document.createElement('div');
  tip.className = 'webtip';
  tip.hidden = true;
  host.append(canvas, tip);

  const named = new Set(
    [...opts.graph.nodes]
      .filter((n) => (opts.degree.get(n.id) ?? 0) > 0)
      .sort((a, b) => (opts.degree.get(b.id)! - opts.degree.get(a.id)!) || (a.id < b.id ? -1 : 1))
      .slice(0, NAMED)
      .map((n) => n.id),
  );

  let placed = new Map<string, Placed>();
  let size = { w: 0, h: 0 };
  let settled = opts.settled ?? null;
  const large = opts.graph.nodes.length > IN_PLACE;
  let stop: (() => void) | null = null;
  // The dots take the drawing's scale where a world is larger than its frame, and never grow past their own size.
  let share = 1;
  const radiusOf = (deg: number) => (2.5 + Math.sqrt(deg) * 1.6) * share;
  let litNow = new Set<string>();

  function measure(): boolean {
    const w = Math.round(host.clientWidth);
    const h = Math.round(Math.max(360, Math.min(720, w * 0.6)));
    if (w === size.w && h === size.h) return false;
    size = { w, h };
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    if (large && !settled) {
      if (!stop) apart(w, h);
      return false;
    }
    const fit = settled ? fitted(settled, w, h) : layOut(opts.graph, opts.degree, w, h);
    placed = fit.placed;
    share = Math.max(LEAST_SHARE, Math.min(1, fit.scale));
    return true;
  }

  function apart(width: number, height: number): void {
    const count = opts.graph.nodes.length.toLocaleString('en');
    const line = h('p', { class: 'webwait', role: 'status' }, `Laying out ${count} elements`);
    const part = h('progress', { class: 'webpart', max: '1', value: '0', 'aria-label': 'Laying out the web' }) as HTMLProgressElement;
    const wait = h('div', { class: 'webwaits' }, line, part);
    host.append(wait);
    const { input, loose } = settleInput(opts.graph, opts.degree, width, height);
    stop = settleApart(input, (done) => (part.value = done), (at) => {
      wait.remove();
      settled = { ids: input.ids, at, loose };
      opts.onSettled(settled);
      size = { w: 0, h: 0 };
      if (measure()) draw();
    });
  }

  function draw(): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    // Asked once for each element: a search reads every name and description.
    litNow = new Set(opts.graph.nodes.filter((n) => placed.has(n.id) && opts.lit(n.id)).map((n) => n.id));
    const faint = Math.min(1, Math.sqrt(FAINT_FROM / Math.max(opts.graph.edges.length, 1)));
    const onInk = `rgba(148,163,184,${(0.28 * faint).toFixed(3)})`;
    const offInk = `rgba(148,163,184,${(0.06 * faint).toFixed(3)})`;
    ctx.lineWidth = 0.6;
    for (const e of opts.graph.edges) {
      const a = placed.get(e.source);
      const b = placed.get(e.target);
      if (!a || !b || e.source === e.target) continue;
      ctx.strokeStyle = litNow.has(e.source) && litNow.has(e.target) ? onInk : offInk;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const n of opts.graph.nodes) {
      const p = placed.get(n.id);
      if (!p) continue;
      ctx.globalAlpha = litNow.has(n.id) ? 1 : 0.15;
      ctx.fillStyle = inkOf(n.type);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radiusOf(opts.degree.get(n.id) ?? 0), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Labels, most linked first, each only where it collides with none drawn before it.
    ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = 'middle';
    const boxes: Array<[number, number, number, number]> = [];
    const order = [...named].sort((a, b) => (opts.degree.get(b)! - opts.degree.get(a)!) || (a < b ? -1 : 1));
    for (const id of order) {
      if (!litNow.has(id)) continue;
      const p = placed.get(id);
      const n = opts.graph.byId.get(id);
      if (!p || !n) continue;
      const text = (n.name || 'Untitled').slice(0, 40);
      const r = radiusOf(opts.degree.get(id) ?? 0);
      const tw = ctx.measureText(text).width;
      const box: [number, number, number, number] = [p.x + r + 3, p.y - 8, p.x + r + 3 + tw, p.y + 8];
      if (box[2] > size.w - 2) continue;
      if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      boxes.push(box);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(text, box[0] + 1, p.y + 1);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(text, box[0], p.y);
    }
  }

  function hit(ev: MouseEvent): string | null {
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    let best: string | null = null;
    let bestD = Infinity;
    for (const n of opts.graph.nodes) {
      const p = placed.get(n.id);
      if (!p || !litNow.has(n.id)) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      const reach = radiusOf(opts.degree.get(n.id) ?? 0) + 5;
      if (d <= reach && d < bestD) {
        best = n.id;
        bestD = d;
      }
    }
    return best;
  }

  canvas.addEventListener('mousemove', (ev) => {
    const id = hit(ev);
    canvas.style.cursor = id ? 'pointer' : 'default';
    if (!id) {
      tip.hidden = true;
      return;
    }
    const p = placed.get(id)!;
    tip.textContent = opts.graph.byId.get(id)?.name || 'Untitled';
    tip.hidden = false;
    tip.style.left = `${p.x + 10}px`;
    tip.style.top = `${p.y - 28}px`;
  });
  canvas.addEventListener('mouseleave', () => (tip.hidden = true));
  canvas.addEventListener('click', (ev) => {
    const id = hit(ev);
    if (id) opts.onOpen(id);
  });

  const ro = new ResizeObserver(() => {
    if (measure()) draw();
  });
  ro.observe(host);
  if (measure()) draw();

  return {
    redraw: draw,
    destroy() {
      stop?.();
      ro.disconnect();
      canvas.remove();
      tip.remove();
    },
  };
}
