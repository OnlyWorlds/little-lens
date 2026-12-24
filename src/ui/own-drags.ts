/**
 * A finger's drag on this element is the page's own while `ours` says so, and the browser is told. For what the page
 * moves itself, never for what scrolls. Without it Chromium reckons a throw from a fast finger though nothing
 * scrolls, and the next tap anywhere on the page only stops that throw: no click comes of it.
 */
export function ownDrags(el: HTMLElement, ours: () => boolean = () => true): void {
  el.addEventListener('touchmove', (e) => { if (e.cancelable && ours()) e.preventDefault(); }, { passive: false });
}
