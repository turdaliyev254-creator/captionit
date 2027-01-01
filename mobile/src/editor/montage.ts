import { buildPhrases, type Phrase } from '../../../shared/captions';
import { Clip, PaceId, Placed, planClips, toSource } from '../../../shared/edit';
import type { Template } from '../../../shared/templates';
import type { Job } from '../api';

// Glue between the shared montage engine and a job from the server.

export const autoClips = (job: Job, pace: PaceId | 'off', t: Pick<Template, 'zooms' | 'transition'>): Clip[] =>
  planClips(job.words, { ...job.analysis, scenes: job.scenes }, job.duration ?? 0, {
    ...(pace === 'off' ? { cutPauses: false, cutDrops: false } : { pace }),
    zooms: t.zooms,
    transition: t.transition,
  });

// Captions never run over a cut. Words that were cut out get captions too, for when a clip is opened again.
export function captionsFor(job: Job, clips: Clip[]): Phrase[] {
  const groups: Job['words'][] = [];
  let last = '';
  for (const w of job.words) {
    const mid = (w.start + w.end) / 2;
    const i = clips.findIndex((c) => mid < c.end);
    const key = `${i}:${i >= 0 && mid >= clips[i].start}`;
    if (key !== last) groups.push([]);
    last = key;
    groups[groups.length - 1].push(w);
  }
  return groups.flatMap((g) => buildPhrases(g));
}

// A caption edited on the finished video's timeline, back in source time. No word may end up in a cut.
export function phraseToSource(p: Phrase, placed: Placed[]): Phrase {
  const words = p.words.map((w) => {
    const start = toSource(placed, w.start);
    const clip = placed.find((c) => start >= c.start && start < c.end);
    const end = toSource(placed, w.end - 0.001);
    return { ...w, start, end: Math.max(start + 0.01, clip ? Math.min(end, clip.end) : end) };
  });
  return { ...p, words, start: words[0]?.start ?? p.start, end: words[words.length - 1]?.end ?? p.end };
}
