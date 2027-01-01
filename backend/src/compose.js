// "Video yasash": trims the silence around each recorded take, brings all takes to one
// size / frame rate and joins them into a single input.mp4 for the normal captioning flow.
const fs = require('fs');
const path = require('path');
const { ffmpeg, probe } = require('./media');

const MAX_LONG_SIDE = 1920;
const MIN_SILENCE = 0.25; // shorter gaps are just pauses between words
const CLICK = 0.15; // sounds shorter than this at the edges are taps on the record button, not speech
const PAD_BEFORE = 0.15;
const PAD_AFTER = 0.25; // word endings fade out, so keep a little more after speech

const even = (n) => 2 * Math.round(n / 2);

// Silent ranges [{ start, end }] from ffmpeg silencedetect output.
function parseSilences(log, duration) {
  const silences = [];
  for (const [, kind, value] of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const t = Math.min(duration, Math.max(0, Number(value)));
    if (kind === 'start') silences.push({ start: t, end: duration });
    else if (silences.length) silences[silences.length - 1].end = t;
  }
  return silences;
}

// What is left between the silences.
function soundsBetween(silences, duration) {
  const sounds = [];
  let t = 0;
  for (const s of silences) {
    if (s.start > t) sounds.push({ start: t, end: s.start });
    t = s.end;
  }
  if (duration > t) sounds.push({ start: t, end: duration });
  return sounds;
}

// The part of a take to keep, given its silent ranges. Pauses in the middle are left alone.
function speechRange(silences, duration) {
  const speech = soundsBetween(silences, duration).filter((s) => s.end - s.start >= CLICK);
  if (!speech.length) return { start: 0, end: duration }; // no speech at all: keep the shot as it is
  return {
    start: Math.max(0, speech[0].start - PAD_BEFORE),
    end: Math.min(duration, speech[speech.length - 1].end + PAD_AFTER),
  };
}

// Silent ranges of `duration` seconds from `from`; null when the whole part is silent.
async function detectSilences(input, duration, from = 0) {
  const part = ['-ss', from.toFixed(3), '-t', duration.toFixed(3), '-i', input, '-map', '0:a:0'];
  // The silence level follows the take's own (gated) loudness, so quiet voices aren't cut
  // and room noise still counts as silence.
  const loudness = await ffmpeg([...part, '-af', 'highpass=f=80,ebur128', '-f', 'null', '-']);
  const lufs = Number([...loudness.matchAll(/\bI:\s+(-?[\d.]+) LUFS/g)].pop()?.[1] ?? -70);
  if (lufs <= -60) return null;
  const noise = Math.min(-30, Math.max(-55, lufs - 18));
  // Sound often stops a moment before the picture; padding makes that tail count as silence too.
  const filter = `highpass=f=80,apad=whole_dur=${duration.toFixed(3)},silencedetect=noise=${noise}dB:d=${MIN_SILENCE}`;
  const log = await ffmpeg([...part, '-af', filter, '-f', 'null', '-']);
  return parseSilences(log, duration);
}

async function detectSpeech(input, duration) {
  const silences = await detectSilences(input, duration);
  return silences ? speechRange(silences, duration) : { start: 0, end: duration };
}

async function soundRanges(input, duration, from) {
  const silences = await detectSilences(input, duration, from);
  // The filters start with a blip of a few milliseconds, which is not in the recording.
  return silences ? soundsBetween(silences, duration).filter((r) => r.end - r.start > 0.04) : [];
}

// Output frame: the orientation most takes use, at the size of its largest take.
function pickCanvas(infos) {
  const isPortrait = (i) => i.height >= i.width;
  const portrait = infos.filter(isPortrait);
  const landscape = infos.filter((i) => !isPortrait(i));
  const group = portrait.length === landscape.length ? (isPortrait(infos[0]) ? portrait : landscape)
    : portrait.length > landscape.length ? portrait : landscape;
  const best = group.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
  const k = Math.min(1, MAX_LONG_SIDE / Math.max(best.width, best.height));
  return { width: even(best.width * k), height: even(best.height * k), fps: Math.max(...infos.map((i) => i.fps)) };
}

function videoFilter(info, { width: w, height: h, fps }, frames) {
  const ratio = info.width / info.height / (w / h);
  // start_time: a cut between two frames must not leave a hole before the first one.
  const rate = `fps=${fps}:start_time=0`;
  // Padding must be finite: ffmpeg before 7 never ends an endless filter here, even with -frames:v.
  const finish = `setsar=1,tpad=stop_mode=clone:stop=${frames},trim=end_frame=${frames},format=yuv420p[v]`;
  // Same shape (give or take a few pixels): fill the frame.
  if (Math.abs(ratio - 1) < 0.03) {
    return `[0:v:0]${rate},scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},${finish}`;
  }
  // Different shape: show the whole picture over a blurred copy of itself. Blurring a small copy is much cheaper.
  const [bw, bh] = [even(w / 8), even(h / 8)];
  return `[0:v:0]${rate},split[a][b];`
    + `[a]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},gblur=sigma=5,scale=${w}:${h},setsar=1[bg];`
    + `[b]scale=${w}:${h}:force_original_aspect_ratio=decrease,setsar=1[fg];`
    + `[bg][fg]overlay=(W-w)/2:(H-h)/2,${finish}`;
}

async function normalizeTake(info, range, canvas, output) {
  // A whole number of frames, so picture and sound end together and don't drift apart over many scenes.
  const frames = Math.max(1, Math.round((range.end - range.start) * canvas.fps));
  const duration = frames / canvas.fps;
  const audioIn = info.hasAudio ? '[0:a:0]' : '[1:a]';
  await ffmpeg([
    '-y', '-ss', range.start.toFixed(3), '-i', info.file,
    ...(info.hasAudio ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
    '-filter_complex',
    `${videoFilter(info, canvas, frames)};`
      + `${audioIn}aresample=48000:async=1:first_pts=0,aformat=sample_fmts=s16:channel_layouts=stereo,apad=whole_dur=${duration.toFixed(6)},`
      // Tiny fades keep the joins free of clicks.
      + `atrim=duration=${duration.toFixed(6)},afade=t=in:d=0.01,afade=t=out:st=${Math.max(0, duration - 0.01).toFixed(6)}:d=0.01[a]`,
    '-map', '[v]', '-map', '[a]', '-frames:v', String(frames),
    // Frequent keyframes: the editor and the export renderer seek a lot.
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', String(canvas.fps), '-video_track_timescale', '90000',
    // PCM until the final join: AAC adds a gap at the start of every piece.
    '-c:a', 'pcm_s16le', output,
  ]);
  return duration;
}

// files: take videos in scene order. Returns where each scene landed in the joined video.
// trim: false keeps the whole takes, for the app's own montage, where every cut can be opened again.
async function composeTakes(files, output, onProgress, { trim = true } = {}) {
  const work = fs.mkdtempSync(path.join(path.dirname(output), 'compose-'));
  try {
    const infos = [];
    for (const [i, file] of files.entries()) {
      const info = await probe(file).catch(() => ({}));
      if (!info.width || !(info.duration > 0)) throw new Error(`${i + 1}-sahnani o‘qib bo‘lmadi. Boshqa video tanlang.`);
      infos.push({ ...info, file });
    }
    const canvas = pickCanvas(infos);

    const parts = [];
    const scenes = [];
    let at = 0;
    for (const [i, info] of infos.entries()) {
      const range = trim && info.hasAudio ? await detectSpeech(info.file, info.duration) : { start: 0, end: info.duration };
      const part = path.join(work, `${i}.mov`);
      const duration = await normalizeTake(info, range, canvas, part);
      parts.push(part);
      scenes.push({ start: at, end: at + duration, trim: range });
      at += duration;
      onProgress?.((i + 1) / infos.length);
    }

    const list = path.join(work, 'list.txt');
    fs.writeFileSync(list, parts.map((p) => `file '${path.basename(p)}'`).join('\n'));
    await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output]);
    return { scenes };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { composeTakes, soundRanges, parseSilences, speechRange, pickCanvas };
