import type { Placed } from './edit';

// Picture effects: on the cut between two clips, and at the start / end of the video. They only move,
// scale, blur or light the picture (no sound), so speech stays in place. Used by preview and export.

export type EffectId =
  | 'none' | 'zoomIn' | 'zoomOut' | 'whooshLeft' | 'whooshRight' | 'whooshUp' | 'whooshDown'
  | 'spin' | 'shake' | 'blur' | 'flash' | 'fade';

export const TRANSITIONS: { id: EffectId; label: string; icon: string }[] = [
  { id: 'none', label: "Yo'q", icon: 'ban-outline' },
  { id: 'zoomIn', label: 'Zoom in', icon: 'expand-outline' },
  { id: 'zoomOut', label: 'Zoom out', icon: 'contract-outline' },
  { id: 'whooshLeft', label: 'Whoosh ←', icon: 'arrow-back-outline' },
  { id: 'whooshRight', label: 'Whoosh →', icon: 'arrow-forward-outline' },
  { id: 'whooshUp', label: 'Whoosh ↑', icon: 'arrow-up-outline' },
  { id: 'whooshDown', label: 'Whoosh ↓', icon: 'arrow-down-outline' },
  { id: 'spin', label: 'Aylanish', icon: 'refresh-outline' },
  { id: 'shake', label: 'Silkinish', icon: 'pulse-outline' },
  { id: 'blur', label: 'Xira', icon: 'water-outline' },
  { id: 'flash', label: 'Chaqnash', icon: 'flash-outline' },
  { id: 'fade', label: 'Qorayish', icon: 'moon-outline' },
];
export const isEffect = (id: unknown): id is EffectId => TRANSITIONS.some((t) => t.id === id);

const HALF = 0.22; // seconds on each side of a cut
const EDGE = 0.55; // length of a start / end effect
const PUNCH = 1.16;

// x, y: fractions of the frame. blur: 0..1. white / black: opacity of a cover.
export type Fx = { scale: number; x: number; y: number; rotate: number; blur: number; white: number; black: number };
const still = (): Fx => ({ scale: 1, x: 0, y: 0, rotate: 0, blur: 0, white: 0, black: 0 });

// p: strength 0..1, highest on the cut. side: -1 before it, 1 after. The picture is always scaled
// up enough to hide its own edges while it moves or turns.
function apply(f: Fx, id: string | undefined, p: number, side: -1 | 1) {
  const move = (dx: number, dy: number) => {
    const shift = 0.24 * p;
    f.scale *= 1 + 2 * shift;
    f.x += dx * side * shift;
    f.y += dy * side * shift;
    f.blur = Math.max(f.blur, p);
  };
  switch (id) {
    case 'zoomIn': // pushes in, and lands from closer up
      f.scale *= 1 + (side < 0 ? 0.7 : 0.25) * p;
      f.blur = Math.max(f.blur, 0.6 * p);
      break;
    case 'zoomOut':
      f.scale *= 1 + (side < 0 ? 0.25 : 0.7) * p;
      f.blur = Math.max(f.blur, 0.6 * p);
      break;
    case 'whooshLeft': move(1, 0); break;
    case 'whooshRight': move(-1, 0); break;
    case 'whooshUp': move(0, 1); break;
    case 'whooshDown': move(0, -1); break;
    case 'spin':
      f.rotate += -side * 14 * p;
      f.scale *= 1 + 0.65 * p;
      f.blur = Math.max(f.blur, 0.7 * p);
      break;
    case 'shake':
      f.scale *= 1 + 0.1 * p;
      f.x += 0.035 * p * Math.sin(p * 19);
      f.y += 0.025 * p * Math.cos(p * 23);
      break;
    case 'blur': f.blur = Math.max(f.blur, p); break;
    case 'flash': f.white = Math.max(f.white, p); break;
    case 'fade': f.black = Math.max(f.black, p); break;
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (p: number) => 1 - (1 - p) ** 3;

export type EdgeEffects = { intro?: string; outro?: string };

// What the picture looks like at edit time t.
export function frameFx(placed: Placed[], edges: EdgeEffects, t: number): Fx {
  const f = still();
  const i = placed.findIndex((c) => t < c.at + c.end - c.start);
  const index = i < 0 ? placed.length - 1 : i;
  const c = placed[index];
  if (!c) return f;
  const length = c.end - c.start;
  const local = clamp01((t - c.at) / length) * length;

  if (c.zoom === 'punch') f.scale *= 1 + (PUNCH - 1) * easeOut(clamp01(local / 0.25));
  if (c.zoom === 'slow') f.scale *= 1 + 0.12 * (local / length);

  // A short clip gets a shorter effect, so the one going out never meets the one coming in.
  const half = Math.min(HALF, length / 2);
  const next = placed[index + 1];
  if (index > 0) apply(f, c.transition, clamp01(1 - local / half) ** 2, 1);
  if (next) apply(f, next.transition, clamp01(1 - (length - local) / half) ** 2, -1);

  const total = placed[placed.length - 1].at + placed[placed.length - 1].end - placed[placed.length - 1].start;
  const edge = Math.min(EDGE, total / 3);
  apply(f, edges.intro, clamp01(1 - t / edge) ** 2, 1);
  apply(f, edges.outro, clamp01(1 - (total - t) / edge) ** 2, -1);
  return f;
}
