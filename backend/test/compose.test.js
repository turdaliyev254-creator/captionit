const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { composeTakes, parseSilences, speechRange, pickCanvas } = require('../src/compose');
const { ffmpeg, probe } = require('../src/media');

const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual}, expected ${expected} ± ${tolerance}`);

// Marks the video track (the first one) as turned by 90 degrees. Written by hand because every
// ffmpeg version has its own option for it.
function rotateFlag(file) {
  const data = fs.readFileSync(file);
  const matrix = data.indexOf('tkhd') + 44;
  [0, 0x10000, 0, -0x10000, 0, 0, 360 * 0x10000, 0, 0x40000000].forEach((v, i) => data.writeInt32BE(v, matrix + i * 4));
  fs.writeFileSync(file, data);
}

test('reads silencedetect output, including silence that runs to the end', () => {
  const log = '[x] silence_start: -0.01\n[x] silence_end: 1.2 | silence_duration: 1.21\n[x] silence_start: 3.5\n';
  assert.deepEqual(parseSilences(log, 5), [{ start: 0, end: 1.2 }, { start: 3.5, end: 5 }]);
});

test('keeps speech with padding and ignores record-button clicks', () => {
  const range = speechRange([{ start: 0.1, end: 1 }, { start: 2, end: 2.6 }, { start: 4, end: 5.95 }], 6);
  near(range.start, 0.85, 1e-9, 'start');
  near(range.end, 4.25, 1e-9, 'end');
});

test('keeps the whole take when there is no speech or no silence', () => {
  assert.deepEqual(speechRange([{ start: 0, end: 4 }], 4), { start: 0, end: 4 });
  assert.deepEqual(speechRange([], 4), { start: 0, end: 4 });
});

test('canvas follows the most common orientation and its largest take', () => {
  assert.deepEqual(
    pickCanvas([{ width: 1920, height: 1080, fps: 25 }, { width: 720, height: 1280, fps: 30 }, { width: 2160, height: 3840, fps: 24 }]),
    { width: 1080, height: 1920, fps: 30 },
  );
});

test('joins takes of different size, frame rate and sound into one in-sync video', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compose-test-'));
  try {
    // A tone between `on` and `off` stands in for speech; faint noise is the room.
    const take = async (name, { size, fps, length, on, off, sound = length, rate = 48000, extra = [] }) => {
      const file = path.join(dir, name);
      await ffmpeg([
        '-y', '-f', 'lavfi', '-i', `testsrc2=s=${size}:r=${fps}:d=${length}`,
        '-f', 'lavfi', '-i', `sine=440:r=${rate}:d=${sound}`, '-f', 'lavfi', '-i', `anoisesrc=a=0.002:r=${rate}:d=${sound}`,
        '-filter_complex', `[1:a]volume='between(t,${on},${off})':eval=frame[t];[t][2:a]amix=2:normalize=0[a]`,
        '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', ...extra, file,
      ]);
      return file;
    };
    // Its sound stops before the picture does.
    const portrait = await take('a.mp4', { size: '360x640', fps: 30, length: 4, on: 1.02, off: 3.02, sound: 3.5 });
    const landscape = await take('b.mov', { size: '640x360', fps: 60, length: 3, on: 0.8, off: 2, rate: 44100, extra: ['-ac', '1'] });
    // Stored sideways with a rotation flag, like phone recordings.
    const rotated = await take('c.mp4', { size: '640x360', fps: 25, length: 3, on: 1, off: 2 });
    rotateFlag(rotated);
    const flagged = await probe(rotated);
    assert.equal(`${flagged.width}x${flagged.height}`, '360x640', 'rotation flag is read');
    const mute = path.join(dir, 'd.mp4');
    await ffmpeg(['-y', '-i', portrait, '-an', '-c', 'copy', '-t', '1', mute]);

    const output = path.join(dir, 'out.mp4');
    const progress = [];
    const { scenes } = await composeTakes([portrait, landscape, rotated, mute], output, (p) => progress.push(p));

    const lengths = scenes.map((s) => s.end - s.start);
    [2.4, 1.6, 1.4].forEach((expected, i) => near(lengths[i], expected, 0.12, `scene ${i + 1} length`));
    assert.deepEqual(progress, [0.25, 0.5, 0.75, 1]);

    const info = await probe(output);
    assert.equal(`${info.width}x${info.height}@${info.fps}`, '360x640@30');
    near(info.duration, scenes.at(-1).end, 0.05, 'total length');

    // The tone of every scene must start where the scene list says it does (padding after each cut).
    const log = await ffmpeg(['-i', output, '-map', '0:a:0', '-af', 'silencedetect=noise=-35dB:d=0.1', '-f', 'null', '-']);
    const starts = parseSilences(log, info.duration).map((s) => s.end);
    scenes.slice(0, 3).forEach((s, i) => near(starts[i], s.start + 0.15, 0.08, `sound of scene ${i + 1}`));

    // Every frame present, evenly spaced.
    const frames = await ffmpeg(['-i', output, '-map', '0:v:0', '-vf', 'showinfo', '-f', 'null', '-']);
    const times = [...frames.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
    near(times.length, scenes.at(-1).end * 30, 0.5, 'frame count');
    times.slice(1).forEach((t, i) => near(t - times[i], 1 / 30, 0.002, `gap after frame ${i}`));

    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('compose-')), [], 'work files removed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('names the scene that cannot be read', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compose-test-'));
  try {
    const bad = path.join(dir, 'bad.mp4');
    fs.writeFileSync(bad, 'not a video');
    await assert.rejects(composeTakes([bad], path.join(dir, 'out.mp4')), /1-sahnani/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
