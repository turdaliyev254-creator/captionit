const test = require('node:test');
const assert = require('node:assert');
const { planClips, findDrops, placeClips, toEdit, toSource, editLength, phrasesToEdit, resizeClip, splitClip } = require('../../shared/edit.ts');
const { frameFx, TRANSITIONS } = require('../../shared/effects.ts');

// "a b c" spoken from `at`, 0.3 s a word.
const say = (text, at) => text.split(' ').map((word, i) => ({ word, start: at + i * 0.3, end: at + i * 0.3 + 0.28 }));
const sound = (words) => ({ start: words[0].start, end: words.at(-1).end });
const inside = (clips, w) => clips.some((c) => c.start <= w.start + 1e-9 && c.end >= w.end - 1e-9);

test('cuts pauses at the edges and in the middle, never a word', () => {
  const a = say('salom do‘stlar bugun', 1.5);
  const b = say('montaj haqida gapiramiz', 4);
  const words = [...a, ...b];
  const clips = planClips(words, { speech: [{ start: 0.05, end: 0.12 }, sound(a), sound(b), { start: 6.5, end: 6.9 }] }, 7);
  assert.equal(clips.length, 2);
  words.forEach((w) => assert.ok(inside(clips, w), w.word));
  assert.ok(clips[0].start > 1.3 && clips[1].end < 5.2, 'pauses around the speech are gone');
});

test('a single recording gets the cut effect only where a long piece went', () => {
  const words = [...say('bir ikki', 0), ...say('uch tort', 1.3), ...say('besh olti', 4)];
  const clips = planClips(words, { speech: [] }, 5, { transition: 'flash' });
  assert.deepEqual(clips.map((c) => c.transition ?? ''), ['', '', 'flash']);
});

test('sound that outlasts the recognised word is kept', () => {
  const words = say('salom', 1);
  const [clip] = planClips(words, { speech: [{ start: 0.9, end: 1.6 }] }, 3);
  assert.ok(clip.start <= 0.9 && clip.end >= 1.6);
});

test('a word that runs into silence does not keep the silence', () => {
  const words = [{ word: 'salom', start: 1, end: 3 }];
  const [clip] = planClips(words, { speech: [{ start: 1, end: 1.4 }] }, 4);
  assert.ok(clip.end < 1.8);
});

test('a repeated start is dropped and the last attempt stays', () => {
  const first = say('bugun men sizga aytib', 0.5);
  const again = say('bugun men sizga aytib beraman', 3);
  const words = [...first, ...again];
  assert.deepEqual(findDrops(words), [{ from: 0, to: 3, reason: 'repeat' }]);
  const clips = planClips(words, { speech: [sound(first), sound(again)] }, 5);
  assert.equal(clips.length, 1);
  again.forEach((w) => assert.ok(inside(clips, w)));
  assert.ok(clips[0].start > first.at(-1).end);
});

test('hesitation goes only when it stands apart from its neighbours', () => {
  const apart = [...say('men', 0), { word: 'eee', start: 0.6, end: 1 }, ...say('keldim', 1.3)];
  assert.ok(!inside(planClips(apart, { speech: [{ start: 0, end: 1.6 }] }, 2), apart[1]));
  const glued = [{ word: 'men', start: 0, end: 0.3 }, { word: 'eee', start: 0.3, end: 0.6 }, { word: 'keldim', start: 0.6, end: 1 }];
  assert.equal(planClips(glued, { speech: [{ start: 0, end: 1 }] }, 1).length, 1);
});

test('a shot without speech stays, and a fully repeated take goes', () => {
  const words = say('bir ikki uch', 4.2);
  const scenes = [{ start: 0, end: 2 }, { start: 2, end: 4 }, { start: 4, end: 6 }];
  assert.equal(planClips(words, { scenes, speech: [sound(words)] }, 6, { transition: 'flash' }).filter((c) => c.transition).length, 2);
  const twice = [...say('bir ikki uch', 0.3), ...say('bir ikki uch', 2.3)];
  const clips = planClips(twice, { scenes: scenes.slice(0, 2), speech: [] }, 4);
  assert.equal(clips.length, 1);
  assert.ok(clips[0].start >= 2);
});

test('edit and source time agree, captions follow the cuts', () => {
  const placed = placeClips([{ id: 'a', start: 1, end: 2 }, { id: 'b', start: 4, end: 5.51 }]);
  assert.ok(Math.abs(editLength(placed) - 2.5) < 0.05);
  for (const t of [0, 0.5, 1, 1.7]) assert.ok(Math.abs(toEdit(placed, toSource(placed, t)) - t) < 1e-9);
  assert.equal(toEdit(placed, 3), 1);
  const words = [{ word: 'x', start: 1.5, end: 1.9 }, { word: 'y', start: 2.5, end: 3 }, { word: 'z', start: 4.2, end: 4.6 }];
  const [p] = phrasesToEdit([{ id: 'p', start: 1.5, end: 4.6, words }], placed);
  assert.deepEqual(p.words.map((w) => w.word), ['x', 'z']);
  assert.ok(Math.abs(p.words[1].start - 1.2) < 1e-9);
});

test('a clip opens up to its neighbour and splits in two', () => {
  const clips = [{ id: 'a', start: 1, end: 2 }, { id: 'b', start: 4, end: 5 }];
  assert.equal(resizeClip(clips, 'a', 'end', 9, 6)[0].end, 4);
  assert.equal(resizeClip(clips, 'a', 'start', -3, 6)[0].start, 0);
  assert.equal(resizeClip(clips, 'b', 'start', 9, 6)[1].start, 4.7);
  assert.equal(splitClip(clips, 1.5).length, 3);
});

test('important moments zoom in without losing any of the video', () => {
  const words = say('bir ikki uch tort besh olti yetti sakkiz', 0);
  const clips = planClips(words, { speech: [sound(words)], zooms: [{ from: 3, to: 5 }] }, 2.5);
  assert.deepEqual(clips.map((c) => c.zoom ?? 'none'), ['none', 'punch', 'none']);
  assert.ok(clips[0].end === clips[1].start && clips[1].end === clips[2].start);
});

test('effects never show the edge of the picture and are gone away from the cut', () => {
  for (const { id } of TRANSITIONS) {
    const placed = placeClips([{ id: 'a', start: 0, end: 2 }, { id: 'b', start: 3, end: 5, transition: id }]);
    for (let t = 0; t <= 4; t += 1 / 60) {
      const f = frameFx(placed, { intro: id, outro: id }, t);
      // Corners of a 9:16 frame, turned back into the moved picture, must still fall on it.
      const r = (f.rotate * Math.PI) / 180;
      for (const [cx, cy] of [[-4.5, -8], [4.5, -8], [-4.5, 8], [4.5, 8]]) {
        const [x, y] = [cx - f.x * 9, cy - f.y * 16];
        const [u, v] = [(x * Math.cos(r) + y * Math.sin(r)) / f.scale, (-x * Math.sin(r) + y * Math.cos(r)) / f.scale];
        assert.ok(Math.abs(u) <= 4.5 + 1e-6 && Math.abs(v) <= 8 + 1e-6, `${id} at ${t.toFixed(2)}`);
      }
    }
    assert.deepEqual(frameFx(placed, {}, 1), { scale: 1, x: 0, y: 0, rotate: 0, blur: 0, white: 0, black: 0 });
  }
});
