import type { Phrase, Word } from './captions';

// Montage engine shared by the app (preview), the export renderer and the server's tests.
// The source video is never cut: an edit is a list of clips, i.e. ranges of the source in order.
// That is what lets a cut be dragged open again. "Source time" is a moment of the full recording,
// "edit time" a moment of the finished video.

export type Range = { start: number; end: number };
export type ClipZoom = 'none' | 'punch' | 'slow';
export type Clip = Range & {
  id: string;
  zoom?: ClipZoom;
  transition?: string; // effect on the cut INTO this clip, see effects.ts
};

export type Drop = { from: number; to: number; reason: 'repeat' | 'filler' }; // word indexes, inclusive
export type Analysis = {
  scenes?: Range[];
  speech?: Range[]; // where there is sound, measured from the audio itself
  drops?: Drop[];
  zooms?: { from: number; to: number }[]; // word indexes of the important moments
};

export type PaceId = 'calm' | 'normal' | 'fast';
// gap: a longer pause is cut. before / after: how much of it stays around the words.
export const PACES: Record<PaceId, { label: string; gap: number; before: number; after: number }> = {
  calm: { label: 'Sokin', gap: 0.8, before: 0.16, after: 0.28 },
  normal: { label: "O'rtacha", gap: 0.45, before: 0.12, after: 0.2 },
  fast: { label: 'Tez', gap: 0.3, before: 0.08, after: 0.14 },
};

export const MIN_CLIP = 0.3;
const NOISE = 0.6; // a shorter sound without words is a click or a breath, not speech
const LONG_CUT = 1; // seconds
const QUIET_TAIL = 0.12; // word endings fade below the silence level

let counter = 0;
export const newClipId = () => `c${Date.now().toString(36)}${(counter++).toString(36)}`;

const plain = (w: string) => w.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// "eee", "mmm", "hmm": sounds, never real words.
const FILLER = /^(e{2,}|a{3,}|m{2,}|hm+|mhm+|u{2,}h?|uhm?|э{2,}|м{2,}|хм+)$/;

// Finds the obvious cases without AI: hesitation sounds, and a start of 3+ words said again right away.
export function findDrops(words: Word[]): Drop[] {
  const w = words.map((x) => plain(x.word));
  const drops: Drop[] = [];
  for (let i = 0; i < w.length; i++) {
    if (FILLER.test(w[i])) {
      drops.push({ from: i, to: i, reason: 'filler' });
      continue;
    }
    for (let j = i + 3; j <= i + 14 && j + 2 < w.length; j++) {
      if (!w[i] || w[i] !== w[j] || w[i + 1] !== w[j + 1] || w[i + 2] !== w[j + 2]) continue;
      drops.push({ from: i, to: j - 1, reason: 'repeat' }); // the last attempt is the one that stays
      i = j - 1;
      break;
    }
  }
  return drops;
}

function union(ranges: Range[], gap = 0): Range[] {
  const out: Range[] = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && r.start - last.end <= gap) last.end = Math.max(last.end, r.end);
    else if (r.end > r.start) out.push({ start: r.start, end: r.end });
  }
  return out;
}

function subtract(ranges: Range[], holes: Range[]): Range[] {
  return holes.reduce<Range[]>(
    (rs, h) => rs.flatMap((r) => (h.end <= r.start || h.start >= r.end ? [r] : [{ start: r.start, end: h.start }, { start: h.end, end: r.end }]))
      .filter((r) => r.end - r.start > 0.02),
    ranges,
  );
}

export type PlanOptions = { pace?: PaceId; cutPauses?: boolean; cutDrops?: boolean; zooms?: boolean; transition?: string };

// The automatic montage: what to keep of the recording.
export function planClips(words: Word[], a: Analysis, duration: number, o: PlanOptions = {}): Clip[] {
  const pace = PACES[o.pace ?? 'normal'];
  const scenes = a.scenes?.length ? a.scenes : [{ start: 0, end: duration }];
  const dropped = new Set<number>();
  if (o.cutDrops !== false) {
    for (const d of [...(a.drops ?? []), ...findDrops(words)]) {
      // A hesitation glued to its neighbours can't be taken out without hurting them.
      const before = d.from > 0 ? words[d.from].start - words[d.from - 1].end : 1;
      const after = d.to < words.length - 1 ? words[d.to + 1].start - words[d.to].end : 1;
      if (d.reason === 'filler' && Math.min(before, after) < 0.06) continue;
      for (let i = d.from; i <= d.to; i++) dropped.add(i);
    }
  }

  const clips: Clip[] = [];
  scenes.forEach((scene, n) => {
    const sounds = (a.speech ?? [])
      .map((s) => ({ start: Math.max(s.start, scene.start), end: Math.min(s.end, scene.end) }))
      .filter((s) => s.end > s.start);
    const inScene = words
      .map((w, i) => ({ start: w.start, end: w.end, i }))
      .filter((w) => (w.start + w.end) / 2 >= scene.start && (w.start + w.end) / 2 < scene.end);
    const kept = inScene.filter((w) => !dropped.has(w.i));
    let ranges: Range[];
    if (o.cutPauses === false && kept.length === inScene.length) ranges = [scene];
    else if (!inScene.length) {
      // No speech in this shot: only the silence around its sound goes.
      const loud = sounds.filter((s) => s.end - s.start >= 0.15);
      ranges = loud.length && o.cutPauses !== false ? [{ start: loud[0].start - pace.before, end: loud[loud.length - 1].end + pace.after }] : [scene];
    } else if (!kept.length) return; // the whole take was repeated later
    else {
      // Holes left by dropped words reach to the middle of the pause on each side at most.
      const holes: Range[] = [];
      inScene.forEach((w, k) => {
        if (!dropped.has(w.i) || (k > 0 && dropped.has(inScene[k - 1].i))) return;
        let e = k;
        while (e + 1 < inScene.length && dropped.has(inScene[e + 1].i)) e++;
        const prev = inScene[k - 1];
        const next = inScene[e + 1];
        holes.push({
          start: prev ? prev.end + Math.min(pace.after, Math.max(0, w.start - prev.end) / 2) : scene.start,
          end: next ? next.start - Math.min(pace.before, Math.max(0, next.start - inScene[e].end) / 2) : scene.end,
        });
      });
      if (o.cutPauses === false) ranges = [scene];
      else {
        const spans: Range[] = kept.map((w) => {
          // Recognised word ends sometimes run into the silence after them: the sound knows better.
          const heard = sounds.filter((s) => s.end > w.start && s.start < w.end);
          if (!heard.length) return w;
          return { start: Math.max(w.start, heard[0].start - QUIET_TAIL), end: Math.min(w.end, heard[heard.length - 1].end + QUIET_TAIL) };
        });
        const first = inScene[0].start;
        const last = inScene[inScene.length - 1].end;
        for (const s of sounds) {
          const hasWord = inScene.some((w) => s.end > w.start && s.start < w.end);
          // Keep sound the recogniser missed between words (it may be speech), not noise around the edges.
          if (hasWord || (s.end - s.start >= NOISE && s.start > first && s.end < last)) spans.push(s);
        }
        ranges = union(spans, pace.gap).map((r) => ({ start: r.start - pace.before, end: r.end + pace.after }));
      }
      ranges = subtract(ranges, holes);
    }
    union(ranges.map((r) => ({ start: Math.max(scene.start, r.start), end: Math.min(scene.end, r.end) })))
      .filter((r) => r.end - r.start >= 0.1)
      .forEach((r, k) => {
        const last = clips[clips.length - 1];
        // Between scenes; in a single recording, where a long piece was taken out.
        const joint = last && (scenes.length > 1 ? k === 0 && n > 0 : r.start - last.end >= LONG_CUT);
        clips.push({ ...r, id: newClipId(), ...(joint && o.transition ? { transition: o.transition } : {}) });
      });
  });
  const result = clips.length ? clips : [{ id: newClipId(), start: 0, end: duration }];
  return o.zooms === false ? result : applyZooms(result, words, a.zooms ?? []);
}

// Important moments become clips of their own, so each can be changed or removed by hand.
function applyZooms(clips: Clip[], words: Word[], zooms: { from: number; to: number }[]): Clip[] {
  let out = clips;
  for (const z of zooms) {
    if (!words[z.from] || !words[z.to]) continue;
    const from = words[z.from].start - 0.04;
    const to = words[z.to].end + 0.08;
    out = out.flatMap((c) => {
      const a = from - c.start < MIN_CLIP ? c.start : from;
      const b = c.end - to < MIN_CLIP ? c.end : to;
      if (b - a < MIN_CLIP || a >= c.end || b <= c.start) return [c];
      const parts: Clip[] = [];
      if (a > c.start) parts.push({ ...c, end: a });
      parts.push({ ...c, id: newClipId(), start: a, end: b, zoom: 'punch', transition: a > c.start ? undefined : c.transition });
      if (b < c.end) parts.push({ ...c, id: newClipId(), start: b, transition: undefined });
      return parts;
    });
  }
  return out;
}

// ---------- timeline ----------

export type Placed = Clip & { at: number }; // at: where the clip starts in the finished video

// Snaps clips to whole frames, so preview, picture and sound agree on every cut.
export function placeClips(clips: Clip[], fps = 30): Placed[] {
  let frames = 0;
  return clips.map((c) => {
    const a = Math.round(c.start * fps);
    const b = Math.max(a + 1, Math.round(c.end * fps));
    const placed = { ...c, start: a / fps, end: b / fps, at: frames / fps };
    frames += b - a;
    return placed;
  });
}

export const editLength = (placed: Placed[]) => {
  const last = placed[placed.length - 1];
  return last ? last.at + last.end - last.start : 0;
};

// Source -> edit time. A moment that was cut out maps to the cut itself.
export function toEdit(placed: Placed[], t: number): number {
  for (const c of placed) {
    if (t < c.start) return c.at;
    if (t < c.end) return c.at + t - c.start;
  }
  return editLength(placed);
}

export function toSource(placed: Placed[], t: number): number {
  for (const c of placed) if (t < c.at + c.end - c.start) return c.start + Math.max(0, t - c.at);
  return placed.length ? placed[placed.length - 1].end : 0;
}

// Overlays and the like: keeps what is still visible, on the edit timeline.
export function itemsToEdit<T extends Range>(items: T[], placed: Placed[]): T[] {
  return items
    .map((i) => ({ ...i, start: toEdit(placed, i.start), end: toEdit(placed, i.end) }))
    .filter((i) => i.end - i.start > 0.02);
}

// Captions: words that were cut out disappear, the rest move with their clip.
export function phrasesToEdit(phrases: Phrase[], placed: Placed[]): Phrase[] {
  return phrases.flatMap((p) => {
    const words = p.words.flatMap((w) => {
      const mid = (w.start + w.end) / 2;
      if (!placed.some((c) => mid >= c.start && mid < c.end)) return [];
      return [{ ...w, start: toEdit(placed, w.start), end: toEdit(placed, w.end) }];
    });
    if (!words.length) return [];
    return [{ ...p, words, start: words[0].start, end: words[words.length - 1].end }];
  });
}

// ---------- hand editing ----------

// Moves one edge of a clip. It can open up to its neighbours, because the source is all still there.
export function resizeClip(clips: Clip[], id: string, edge: 'start' | 'end', t: number, duration: number): Clip[] {
  const i = clips.findIndex((c) => c.id === id);
  if (i < 0) return clips;
  const c = clips[i];
  const min = clips[i - 1]?.end ?? 0;
  const max = clips[i + 1]?.start ?? duration;
  const next = edge === 'start'
    ? { ...c, start: Math.max(min, Math.min(t, c.end - MIN_CLIP)) }
    : { ...c, end: Math.min(max, Math.max(t, c.start + MIN_CLIP)) };
  return clips.map((x) => (x.id === id ? next : x));
}

export function splitClip(clips: Clip[], t: number): Clip[] {
  return clips.flatMap((c) =>
    t - c.start >= MIN_CLIP && c.end - t >= MIN_CLIP ? [{ ...c, end: t }, { ...c, id: newClipId(), start: t, transition: undefined }] : [c],
  );
}
