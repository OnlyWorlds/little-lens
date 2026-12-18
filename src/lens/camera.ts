/**
 * Where a person stands over the world web: how near, and the point of the drawing at the middle of the
 * frame, as a share of its width and height, so a frame that changes size keeps about the same place. The view
 * never leaves the drawing: at 1 it is the whole web, and there is nowhere to move it.
 */

export interface Camera {
  /** 1 is the whole web; 2 shows half its width. */
  near: number;
  x: number;
  y: number;
}

export interface Frame {
  w: number;
  h: number;
}

export const WHOLE: Camera = { near: 1, x: 0.5, y: 0.5 };

/** Over a point of the drawing, the view kept inside it. */
export function held(near: number, x: number, y: number): Camera {
  const half = 0.5 / near;
  const keep = (v: number) => Math.min(1 - half, Math.max(half, v));
  return { near, x: keep(x), y: keep(y) };
}

/** A point of the drawing, in the frame. */
export function toFrame(c: Camera, f: Frame, x: number, y: number): [number, number] {
  return [(x - c.x * f.w) * c.near + f.w / 2, (y - c.y * f.h) * c.near + f.h / 2];
}

/** Nearer (or farther) by a factor, the point under (sx, sy) staying where it is as far as the edge allows. */
export function zoomAt(c: Camera, f: Frame, sx: number, sy: number, factor: number, most: number): Camera {
  const near = Math.min(most, Math.max(1, c.near * factor));
  const apart = 1 / c.near - 1 / near;
  return held(near, c.x + ((sx - f.w / 2) * apart) / f.w, c.y + ((sy - f.h / 2) * apart) / f.h);
}

/** The drawing moved by (dx, dy) pixels of the frame. */
export function panBy(c: Camera, f: Frame, dx: number, dy: number): Camera {
  return held(c.near, c.x - dx / c.near / f.w, c.y - dy / c.near / f.h);
}

/** How near a person can come: until the layout's closest neighbours stand well apart, and six times at least. */
export function nearest(scale: number): number {
  return Math.max(6, 4 / scale);
}
