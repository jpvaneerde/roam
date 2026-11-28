// Touch gestures as Svelte actions: swipes and long-press. Mouse drags count too.

export interface SwipeHandlers {
  left?: () => void;
  right?: () => void;
  up?: () => void;
  down?: () => void;
  /** While dragging: how far (px) in the dominant direction, to let the element follow the finger. */
  move?: (dx: number, dy: number) => void;
  end?: () => void;
}

const IGNORE = 'input, select, textarea, [data-no-swipe]';

export function swipe(node: HTMLElement, handlers: SwipeHandlers) {
  let h = handlers;
  let start: { x: number; y: number; t: number; id: number } | null = null;
  let axis: 'x' | 'y' | null = null;

  const down = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest(IGNORE) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    start = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId };
    axis = null;
  };
  const move = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!axis && Math.hypot(dx, dy) > 10) axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (axis) h.move?.(axis === 'x' ? dx : 0, axis === 'y' ? dy : 0);
  };
  const up = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const fast = Date.now() - start.t < 600;
    const far = (d: number) => Math.abs(d) > (fast ? 50 : 110);
    start = null;
    h.end?.();
    if (axis === 'x' && far(dx)) (dx < 0 ? h.left : h.right)?.();
    else if (axis === 'y' && far(dy)) (dy < 0 ? h.up : h.down)?.();
    // A swipe isn't a tap: swallow the click that follows.
    if (axis && (far(dx) || far(dy))) node.addEventListener('click', (ev) => ev.stopPropagation(), { capture: true, once: true });
    axis = null;
  };
  const cancel = () => {
    start = null;
    axis = null;
    h.end?.();
  };

  node.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move, { passive: true });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  return {
    update(n: SwipeHandlers) {
      h = n;
    },
    destroy() {
      node.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    },
  };
}

/** Hold a finger on it (~0.5 s) to call `fn`; also right-click on a computer. */
export function longpress(node: HTMLElement, fn: () => void) {
  let f = fn;
  let timer: number | undefined;
  let at: { x: number; y: number } | null = null;
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    at = { x: e.clientX, y: e.clientY };
    timer = window.setTimeout(() => {
      navigator.vibrate?.(15);
      f();
      node.addEventListener('click', (ev) => (ev.stopPropagation(), ev.preventDefault()), { capture: true, once: true });
    }, 480);
  };
  const move = (e: PointerEvent) => {
    if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 10) clearTimeout(timer);
  };
  const stop = () => clearTimeout(timer);
  const ctx = (e: MouseEvent) => {
    e.preventDefault();
    f();
  };
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', stop);
  node.addEventListener('pointercancel', stop);
  node.addEventListener('contextmenu', ctx);
  return {
    update(n: () => void) {
      f = n;
    },
    destroy() {
      clearTimeout(timer);
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', stop);
      node.removeEventListener('pointercancel', stop);
      node.removeEventListener('contextmenu', ctx);
    },
  };
}
