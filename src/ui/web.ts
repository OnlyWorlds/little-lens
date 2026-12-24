/**
 * The world web on a canvas: every kept element once, laid out to rest before the first paint,
 * dot size by links, the most linked named where their labels do not collide. A filter (a kind,
 * a search) dims the rest in place; the layout never moves for it. A large world is laid out apart
 * from the page, a line saying how far along it is, and drawn smaller, so its dots do not cover it.
 *
 * The wheel, two fingers and the buttons come nearer and a drag moves (`camera.ts`): the dots grow to their
 * own size and stand apart, and more of them are named. With the whole web in view the page keeps its own
 * scroll: one finger and the wheel turned away still move the page, and so does the wheel turned back, until
 * the web's top is in view again.
 */

import { held, nearest, panBy, toFrame, WHOLE, zoomAt, type Camera } from '../lens/camera';
import type { WorldGraph } from '../lens/graph';
import { fitted, IN_PLACE, layOut, settleApart, settleInput, type Placed, type Settled } from '../lens/layout';
import { settle } from '../lens/settle';
import { h, inkOf } from './dom';
import { ownDrags } from './own-drags';

export const NAMED = 22;
/** The most names drawn once a person has come nearer. */
const NAMED_NEAR = 60;

export interface WebOptions {
  graph: WorldGraph;
  degree: Map<string, number>;
  /** Whether an element is lit; the rest are dimmed. */
  lit: (id: string) => boolean;
  onOpen: (id: string) => void;
  /** Where the zoom buttons go: beside the web, never over it, since no dot under them could be reached. */
  zooms: HTMLElement;
  /** Where this same web settled before, when the page kept it. */
  settled?: Settled;
  /** A large web has settled: the page keeps it, so coming back draws at once. */
  onSettled: (s: Settled) => void;
  /** A small web is handed to `onSettled` too, so a world read again under the person draws where it stood. */
  keepSmall?: boolean;
  /** Where the person stood when they left this web, when the page kept it. */
  camera?: Camera;
  /** The person moved: the page keeps where they stand, so coming back from an element lands there. */
  onCamera: (c: Camera) => void;
}

export interface WebHandle {
  redraw(): void;
  destroy(): void;
}

/** The least a large web's dots shrink to, so each can still be seen and pressed. */
const LEAST_SHARE = 0.4;
/** A web of more links than this draws each fainter, so the lines stay lines. */
const FAINT_FROM = 4000;
/** The most links drawn in each frame of a move; the rest come back once it rests. */
const MOVING_LINKS = 5000;
/** How long after the last step of a move the web is at rest, in milliseconds. */
const REST = 140;
/** How fast the dots grow toward their own size as a person comes nearer: slower than the room between them. */
const GROWTH = 0.35;
/** A press that moves farther than this is a drag, and opens nothing. */
const PRESS_SLACK = { mouse: 4, finger: 15 };
/** How long the wheel stays with what it last moved, the web or the page, so one turn never moves both. */
const WHEEL_REST = 250;
/** With less of the page than this above the web, the wheel turned back is the page's: the search and the buttons are up there. */
const ROOM_ABOVE = 60;
/** Come back out to less than this, the whole web is meant; on the way in it is a gentle wheel's first step. */
const ALMOST_WHOLE = 1.08;

export function mountWeb(host: HTMLElement, opts: WebOptions): WebHandle {
  const canvas = document.createElement('canvas');
  canvas.className = 'webcanvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `The world web: ${opts.graph.nodes.length} elements and ${opts.graph.edges.length} links. The List view names each one.`);
  const tip = document.createElement('div');
  tip.className = 'webtip';
  tip.hidden = true;
  // Safari does not focus a button a mouse presses: taken here, so the arrow keys move the web in every browser.
  const button = (text: string, label: string, act: () => void) =>
    h('button', {
      type: 'button', class: 'webzoom', 'aria-label': label,
      onclick: (ev: Event) => { (ev.currentTarget as HTMLElement).focus({ preventScroll: true }); act(); },
    }, text);
  const inBtn = button('+', 'Zoom in', () => step(1.6));
  const outBtn = button('−', 'Zoom out', () => step(1 / 1.6));
  const fitBtn = button('Fit', 'Fit the whole web', () => move(WHOLE));
  const { zooms } = opts;
  zooms.append(outBtn, inBtn, fitBtn);
  zooms.hidden = true;
  host.append(canvas, tip);

  // Most linked first: the whole web names the first of these, and a nearer view the first in view.
  const order = [...opts.graph.nodes].sort((a, b) => (opts.degree.get(b.id) ?? 0) - (opts.degree.get(a.id) ?? 0) || (a.id < b.id ? -1 : 1));
  const named = order.filter((n) => (opts.degree.get(n.id) ?? 0) > 0).slice(0, NAMED);

  let placed = new Map<string, Placed>();
  let size = { w: 0, h: 0 };
  let ratio = 0;
  let settled = opts.settled ?? null;
  const large = opts.graph.nodes.length > IN_PLACE;
  let stop: (() => void) | null = null;
  // The dots take the drawing's scale where a world is larger than its frame, and never grow past their own size.
  let share = 1;
  let scale = 1;
  let camera = opts.camera && opts.camera.near >= ALMOST_WHOLE ? opts.camera : WHOLE;
  const radiusOf = (deg: number) => (2.5 + Math.sqrt(deg) * 1.6) * share;
  let litNow = new Set<string>();

  function measure(): boolean {
    const w = Math.round(host.clientWidth);
    const h = Math.round(Math.max(360, Math.min(720, w * 0.6)));
    const dpr = window.devicePixelRatio || 1;
    if (w === size.w && h === size.h && dpr === ratio) return false;
    size = { w, h };
    ratio = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    if (large && !settled) {
      if (!stop) apart(w, h);
      return false;
    }
    if (!settled && opts.keepSmall) {
      const { input, loose } = settleInput(opts.graph, opts.degree, w, h);
      settled = { ids: input.ids, at: settle(input), loose };
      opts.onSettled(settled);
    }
    const fit = settled ? fitted(settled, w, h) : layOut(opts.graph, opts.degree, w, h);
    placed = fit.placed;
    scale = fit.scale;
    zooms.hidden = false;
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
      if (measure()) start();
    });
  }

  /** The drawing has its places: what is lit is asked, and it is drawn. */
  function start(): void {
    light();
    draw();
  }

  /**
   * What the filter lights, asked once for each element: a search reads every name and description.
   * Where something is lit and none of it is in view, the whole web shows where it is.
   */
  function light(): void {
    litNow = new Set(opts.graph.nodes.filter((n) => placed.has(n.id) && opts.lit(n.id)).map((n) => n.id));
    if (camera.near > 1 && litNow.size > 0 && !litInView(camera)) stand(WHOLE);
  }

  const litInView = (c: Camera) => [...litNow].some((id) => inView(toFrame(c, size, placed.get(id)!.x, placed.get(id)!.y), 0));

  const place = (p: Placed) => toFrame(camera, size, p.x, p.y);
  const inView = (p: [number, number], slack: number) => p[0] >= -slack && p[0] <= size.w + slack && p[1] >= -slack && p[1] <= size.h + slack;

  /** The next frame draws, once, however many steps came before it. */
  let due = 0;
  let rest = 0;
  function stand(to: Camera): void {
    camera = to;
    tip.hidden = true;
    opts.onCamera(camera);
  }
  function move(to: Camera, back = to.near < camera.near): void {
    stand(to);
    due ||= requestAnimationFrame(() => draw(true));
    window.clearTimeout(rest);
    rest = window.setTimeout(() => {
      // A hair from the whole web, the page would be held for nothing a person can see.
      if (back && down.size === 0 && camera.near < ALMOST_WHOLE) stand(WHOLE);
      draw();
    }, REST);
  }

  // A frame that grew can leave the person nearer than it now allows: they stay, and come no nearer.
  const most = () => Math.max(nearest(scale), camera.near);

  /** A button's step, about the middle; where that would leave nothing to see, toward the lit dot nearest the middle. */
  function step(factor: number): void {
    const to = zoomAt(camera, size, size.w / 2, size.h / 2, factor, most());
    if (to.near <= camera.near || litNow.size === 0 || litInView(to)) return move(to);
    let best: Placed | null = null;
    let bestD = Infinity;
    for (const id of litNow) {
      const p = placed.get(id)!;
      const [x, y] = place(p);
      const d = Math.hypot(x - size.w / 2, y - size.h / 2);
      if (d < bestD) [best, bestD] = [p, d];
    }
    move(held(to.near, best!.x / size.w, best!.y / size.h));
  }

  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] };
  zooms.addEventListener('keydown', (ev) => {
    const by = ARROWS[ev.key];
    // With Alt, Ctrl or Cmd held the arrows are the browser's (Alt and left goes back).
    if (!by || camera.near === 1 || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    ev.preventDefault();
    move(panBy(camera, size, by[0], by[1]));
  });

  /** A frame of a move draws a share of a large world's links, each stronger, so it keeps up with the hand. */
  function draw(moving = false): void {
    cancelAnimationFrame(due);
    due = 0;
    if (!moving) window.clearTimeout(rest);
    // Carried to a screen of another density: the canvas is made for it first.
    if ((window.devicePixelRatio || 1) !== ratio) measure();
    share = Math.min(1, Math.max(LEAST_SHARE, Math.min(1, scale)) * Math.pow(camera.near, GROWTH));
    const every = moving ? Math.ceil(opts.graph.edges.length / MOVING_LINKS) : 1;
    const whole = camera.near === 1;
    // One finger scrolls the page past the whole web, and moves the web once it is nearer.
    canvas.style.touchAction = whole ? 'pan-x pan-y' : 'none';
    // Said, never disabled: a button that went dead under the finger would drop the keyboard's place.
    inBtn.setAttribute('aria-disabled', String(camera.near >= most()));
    outBtn.setAttribute('aria-disabled', String(whole));
    fitBtn.setAttribute('aria-disabled', String(whole));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    const at = new Map<string, [number, number]>();
    for (const [id, p] of placed) at.set(id, place(p));
    const faint = Math.min(1, Math.sqrt((FAINT_FROM * every) / Math.max(opts.graph.edges.length, 1)));
    const onInk = `rgba(148,163,184,${(0.28 * faint).toFixed(3)})`;
    const offInk = `rgba(148,163,184,${(0.06 * faint).toFixed(3)})`;
    ctx.lineWidth = 0.6;
    for (let i = 0; i < opts.graph.edges.length; i += every) {
      const e = opts.graph.edges[i];
      const a = at.get(e.source);
      const b = at.get(e.target);
      if (!a || !b || e.source === e.target) continue;
      // A line wholly past one side of the frame crosses none of it.
      if ((a[0] < 0 && b[0] < 0) || (a[1] < 0 && b[1] < 0) || (a[0] > size.w && b[0] > size.w) || (a[1] > size.h && b[1] > size.h)) continue;
      ctx.strokeStyle = litNow.has(e.source) && litNow.has(e.target) ? onInk : offInk;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    for (const n of opts.graph.nodes) {
      const p = at.get(n.id);
      if (!p || !inView(p, 40)) continue;
      ctx.globalAlpha = litNow.has(n.id) ? 1 : 0.15;
      ctx.fillStyle = inkOf(n.type);
      ctx.beginPath();
      ctx.arc(p[0], p[1], radiusOf(opts.degree.get(n.id) ?? 0), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Labels, most linked first, each only where it collides with none drawn before it.
    ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = 'middle';
    const boxes: Array<[number, number, number, number]> = [];
    for (const n of whole ? named : order) {
      if (boxes.length >= NAMED_NEAR) break;
      const { id } = n;
      const p = at.get(id);
      if (!litNow.has(id) || !p || !inView(p, 0)) continue;
      const text = (n.name || 'Untitled').slice(0, 40);
      const r = radiusOf(opts.degree.get(id) ?? 0);
      const tw = ctx.measureText(text).width;
      const box: [number, number, number, number] = [p[0] + r + 3, p[1] - 8, p[0] + r + 3 + tw, p[1] + 8];
      if (box[2] > size.w - 2) continue;
      if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      boxes.push(box);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(text, box[0] + 1, p[1] + 1);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(text, box[0], p[1]);
    }
  }

  function local(ev: { clientX: number; clientY: number }): [number, number] {
    const rect = canvas.getBoundingClientRect();
    return [ev.clientX - rect.left, ev.clientY - rect.top];
  }

  function hit(ev: MouseEvent): string | null {
    const [x, y] = local(ev);
    let best: string | null = null;
    let bestD = Infinity;
    for (const n of opts.graph.nodes) {
      const p = placed.get(n.id);
      if (!p || !litNow.has(n.id)) continue;
      const [px, py] = place(p);
      const d = Math.hypot(px - x, py - y);
      const reach = radiusOf(opts.degree.get(n.id) ?? 0) + 5;
      if (d <= reach && d < bestD) {
        best = n.id;
        bestD = d;
      }
    }
    return best;
  }

  canvas.addEventListener('mousemove', (ev) => {
    if (dragged) return;
    const id = hit(ev);
    canvas.style.cursor = id ? 'pointer' : atRest();
    if (!id) {
      tip.hidden = true;
      return;
    }
    const [px, py] = place(placed.get(id)!);
    tip.textContent = opts.graph.byId.get(id)?.name || 'Untitled';
    tip.hidden = false;
    // Past the right edge it would widen the page: it stands on the dot's other side there.
    const wide = tip.offsetWidth;
    tip.style.left = `${px + 10 + wide > size.w ? Math.max(0, px - 10 - wide) : px + 10}px`;
    tip.style.top = `${py - 28}px`;
  });
  canvas.addEventListener('mouseleave', () => (tip.hidden = true));

  // The pointers down on the web. One drags it; two bring it nearer, the point between them staying between them.
  const down = new Map<number, [number, number]>();
  const atRest = () => (camera.near > 1 ? 'grab' : 'default');
  let from: [number, number] = [0, 0];
  let dragged = false;
  let pinch: { apart: number; mid: [number, number]; camera: Camera } | null = null;
  const between = () => {
    const [a, b] = [...down.values()];
    return { apart: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number] };
  };
  // Nearer, a finger moves the web; the whole of it lets the page scroll past.
  ownDrags(canvas, () => camera.near > 1);
  canvas.addEventListener('pointerdown', (ev) => {
    // A first pointer going down means no other is: one whose end never came is let go.
    if (ev.isPrimary) {
      down.clear();
      dragged = false;
      pinch = null;
      from = local(ev);
    }
    if (zooms.hidden || ev.button !== 0) return;
    down.set(ev.pointerId, local(ev));
    if (down.size === 2) {
      dragged = true;
      pinch = { ...between(), camera };
    }
  });
  canvas.addEventListener('pointermove', (ev) => {
    const last = down.get(ev.pointerId);
    if (!last) return;
    // Let go outside the web: the press is over.
    if (ev.pointerType === 'mouse' && ev.buttons === 0) return up(ev);
    const now = local(ev);
    if (pinch) {
      down.set(ev.pointerId, now);
      if (down.size !== 2) return;
      const { apart, mid } = between();
      const nearer = zoomAt(pinch.camera, size, pinch.mid[0], pinch.mid[1], apart / pinch.apart, most());
      return move(panBy(nearer, size, mid[0] - pinch.mid[0], mid[1] - pinch.mid[1]));
    }
    // More fingers than two move nothing.
    if (down.size > 1) {
      down.set(ev.pointerId, now);
      return;
    }
    if (!dragged) {
      if (Math.hypot(now[0] - from[0], now[1] - from[1]) <= (ev.pointerType === 'mouse' ? PRESS_SLACK.mouse : PRESS_SLACK.finger)) return;
      dragged = true;
      if (camera.near > 1) canvas.style.cursor = 'grabbing';
      // Held only once it is a drag, so a press on a dot stays a plain press.
      canvas.setPointerCapture(ev.pointerId);
    }
    down.set(ev.pointerId, now);
    // The whole web has nowhere to go, but a drag over it is still no press.
    if (camera.near > 1) move(panBy(camera, size, now[0] - last[0], now[1] - last[1]));
  });
  function up(ev: PointerEvent): void {
    down.delete(ev.pointerId);
    // A finger left: two still down go on as a pinch from here, one goes on as a drag.
    pinch = down.size === 2 ? { ...between(), camera } : null;
    if (!dragged || down.size > 0) return;
    canvas.style.cursor = atRest();
    if (camera.near > 1 && camera.near < ALMOST_WHOLE) move(camera, true);
    // After the click this release may make, which is the drag's and opens nothing.
    setTimeout(() => (dragged = down.size > 0 && dragged));
  }
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);

  let webTurn = -Infinity;
  let pageTurn = -Infinity;
  canvas.addEventListener(
    'wheel',
    (ev) => {
      if (zooms.hidden) return;
      // Over the whole web the wheel is the page's while it turns away, and while it turns back to bring the web's
      // top into view; what one turn began, the web or the page, it ends with.
      if (camera.near === 1 && !ev.ctrlKey && ev.timeStamp - webTurn > WHEEL_REST) {
        if (ev.deltaY >= 0 || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
        const toTop = window.scrollY > 0 && canvas.getBoundingClientRect().top < ROOM_ABOVE;
        if (toTop || ev.timeStamp - pageTurn <= WHEEL_REST) {
          pageTurn = ev.timeStamp;
          return;
        }
      }
      ev.preventDefault();
      webTurn = ev.timeStamp;
      const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1;
      // Two fingers on a trackpad arrive as a wheel with Ctrl held, in much smaller steps.
      const rate = ev.ctrlKey ? 0.01 : 0.0015;
      // A mouse's wheel with Ctrl held still turns in whole notches: one is no more than a quick pinch's step.
      const turn = ev.ctrlKey ? Math.max(-25, Math.min(25, ev.deltaY * unit)) : ev.deltaY * unit;
      const [x, y] = local(ev);
      const to = zoomAt(camera, size, x, y, Math.exp(-turn * rate), most());
      if (to.near !== camera.near) move(to);
    },
    { passive: false },
  );
  canvas.addEventListener('click', (ev) => {
    if (dragged) return;
    const id = hit(ev);
    if (id) opts.onOpen(id);
  });

  // A frame later: the canvas's new height changes the host it watches, which Safari reports as an error in the same frame.
  let resized = 0;
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(resized);
    resized = requestAnimationFrame(() => {
      if (measure()) start();
    });
  });
  ro.observe(host);
  if (measure()) start();

  return {
    redraw() {
      light();
      draw();
    },
    destroy() {
      stop?.();
      cancelAnimationFrame(due);
      cancelAnimationFrame(resized);
      window.clearTimeout(rest);
      ro.disconnect();
      canvas.remove();
      tip.remove();
      zooms.replaceChildren();
    },
  };
}
