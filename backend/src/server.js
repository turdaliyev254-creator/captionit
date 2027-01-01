require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const cors = require('cors');
const { probe, extractAudio, makeThumbnail, makeAvatar } = require('./media');
const { composeTakes } = require('./compose');
const { transcribe } = require('./transcribe');
const heicConvert = require('heic-convert');
const { splitScript, MAX_CHARS } = require('./script');
const { renderCaptioned, getBundle } = require('./render');
const { openDb } = require('./db');
const { createAuth, HttpError } = require('./auth');
const { mountLegal } = require('./legal');
const { createMusicLibrary } = require('./musicLibrary');
const { TRANSITION_MODES } = require('./transitions');
const { findMoments, findSpeech, cutAudio, mixMusic } = require('./montage');
// Node runs these TypeScript files as they are (types are just skipped).
const { placeClips, editLength } = require('../../shared/edit.ts');
const { MUSIC_FADE_IN, MUSIC_FADE_OUT } = require('../../shared/music.ts');
const { isEffect } = require('../../shared/effects.ts');

const PORT = Number(process.env.PORT || 4000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = openDb(DATA_DIR);
const auth = createAuth({ db, dataDir: DATA_DIR });
const library = createMusicLibrary({ apiKey: process.env.EPIDEMIC_SOUND_API_KEY });

// The renderer (headless Chrome on this machine) fetches media with this per-process key.
const INTERNAL_KEY = crypto.randomBytes(24).toString('hex');

// Jobs live in memory and are mirrored to data/<id>/job.json so a server restart keeps them.
const jobs = new Map();
for (const id of fs.readdirSync(DATA_DIR)) {
  try {
    const job = JSON.parse(fs.readFileSync(path.join(DATA_DIR, id, 'job.json'), 'utf8'));
    // Work interrupted by a restart can't resume; let the client retry.
    if (['assembling', 'transcribing', 'rendering'].includes(job.status)) Object.assign(job, { status: 'error', error: 'Server qayta ishga tushdi, qaytadan urinib ko‘ring' });
    jobs.set(id, job);
  } catch {}
}
function save(job) {
  if (!jobs.has(job.id)) return; // deleted while it was being processed
  fs.writeFileSync(path.join(job.dir, 'job.json'), JSON.stringify(job));
}
function removeJob(job) {
  jobs.delete(job.id);
  fs.rmSync(job.dir, { recursive: true, force: true });
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const id = crypto.randomUUID();
      req.jobId = id;
      const dir = path.join(DATA_DIR, id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, 'input' + (path.extname(file.originalname) || '.mp4')),
  }),
  limits: { fileSize: 2 * 1024 * 1024 * 1024 },
});

// Images / clips placed over the video, stored next to the job.
const assetUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(req.job.dir, 'assets');
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + (path.extname(file.originalname) || '')),
  }),
  limits: { fileSize: 500 * 1024 * 1024 },
});

// Recorded scenes waiting to be joined into one video.
const MAX_TAKES = 20;
const MAX_CLIPS = 300;
const takeUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(req.job.dir, 'takes');
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + (path.extname(file.originalname) || '.mp4')),
  }),
  limits: { fileSize: 2 * 1024 * 1024 * 1024 },
});

// Scene uploads that were never finished (app closed, connection lost) are dropped after a day.
function dropStaleUploads() {
  for (const job of [...jobs.values()]) {
    if (job.status === 'uploading' && Date.now() - job.createdAt > 24 * 3600 * 1000) removeJob(job);
  }
}
dropStaleUploads();
setInterval(dropStaleUploads, 3600 * 1000).unref();

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
mountLegal(app);

// async route helper: forwards rejections to the error handler.
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function publicJob(job) {
  const { input, dir, userId, ...rest } = job;
  return rest;
}

// Loads :id and makes sure it belongs to the signed-in user (404 otherwise, so ids don't leak).
function ownJob(req, res, next) {
  const job = jobs.get(req.params.id);
  if (!job || job.userId !== req.user.id) return next(new HttpError(404, 'Video topilmadi', 'not_found'));
  req.job = job;
  next();
}

// Media files: the owner (token in header or ?token=) or the local renderer (?k=).
function mediaAccess(req, res, next) {
  if (req.query.k === INTERNAL_KEY) {
    req.job = jobs.get(req.params.id);
    return req.job ? next() : next(new HttpError(404, 'Video topilmadi'));
  }
  auth.requireUser(req, res, (err) => (err ? next(err) : ownJob(req, res, next)));
}

app.get('/health', (req, res) => res.json({ ok: true }));

// ---------- auth ----------

app.post('/auth/otp/start', h(async (req, res) => res.json(await auth.startOtp(req.body?.phone))));
app.post('/auth/otp/verify', h(async (req, res) => res.json(await auth.verifyOtp(req.body?.phone, req.body?.code, req.body?.name))));
app.post('/auth/google', h(async (req, res) => res.json(await auth.signInGoogle(req.body?.idToken))));
app.post('/auth/apple', h(async (req, res) => res.json(await auth.signInApple(req.body?.identityToken, req.body?.fullName))));

app.get('/me', auth.requireUser, (req, res) => {
  const videos = [...jobs.values()].filter((j) => j.userId === req.user.id && j.status === 'done').length;
  res.json({ user: auth.publicUser(req.user), videos });
});

app.patch('/me', auth.requireUser, (req, res) => {
  if (typeof req.body?.name === 'string') auth.updateName(req.user.id, req.body.name.slice(0, 60));
  if (typeof req.body?.email === 'string') auth.updateEmail(req.user.id, req.body.email.slice(0, 120));
  res.json({ user: auth.publicUser(auth.getUser(req.user.id)) });
});

// Change phone: send a code to the new number, then confirm it.
app.post('/me/phone/start', auth.requireUser, h(async (req, res) => res.json(await auth.startOtp(req.body?.phone))));
app.post('/me/phone/verify', auth.requireUser, (req, res) => {
  res.json({ user: auth.publicUser(auth.changePhone(req.user.id, req.body?.phone, req.body?.code)) });
});

const avatarDir = path.join(DATA_DIR, 'avatars');
fs.mkdirSync(avatarDir, { recursive: true });
const avatarUpload = multer({ dest: path.join(avatarDir, 'tmp'), limits: { fileSize: 25 * 1024 * 1024 } });

app.post('/me/avatar', auth.requireUser, avatarUpload.single('file'), h(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file is required (field "file")' });
  try {
    let src = req.file.path;
    if (/hei[cf]/i.test(req.file.mimetype) || /\.hei[cf]$/i.test(req.file.originalname)) {
      const output = await heicConvert({ buffer: fs.readFileSync(src), format: 'JPEG', quality: 0.9 });
      src = `${req.file.path}.jpg`;
      fs.writeFileSync(src, Buffer.from(output));
    }
    await makeAvatar(src, path.join(avatarDir, `${req.user.id}.jpg`));
    if (src !== req.file.path) fs.rmSync(src, { force: true });
  } finally {
    fs.rmSync(req.file.path, { force: true });
  }
  auth.setAvatar(req.user.id, Date.now());
  res.json({ user: auth.publicUser(auth.getUser(req.user.id)) });
}));

app.delete('/me/avatar', auth.requireUser, (req, res) => {
  fs.rmSync(path.join(avatarDir, `${req.user.id}.jpg`), { force: true });
  auth.setAvatar(req.user.id, null);
  res.json({ user: auth.publicUser(auth.getUser(req.user.id)) });
});

app.get('/me/avatar', auth.requireUser, (req, res) => {
  const file = path.join(avatarDir, `${req.user.id}.jpg`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'no avatar' });
  res.sendFile(file);
});

// Explicit permission to send audio (or, with kind "script", script text) to a third-party AI (App Store guideline 5.1.2(i)).
app.post('/me/consent', auth.requireUser, (req, res) => {
  if (req.body?.kind === 'script') auth.giveScriptConsent(req.user.id);
  else if (req.body?.kind === 'montage') auth.giveMontageConsent(req.user.id);
  else auth.giveConsent(req.user.id);
  res.json({ user: auth.publicUser(auth.getUser(req.user.id)) });
});

// In-app account deletion (App Store guideline 5.1.1(v)): user row and all their files.
app.delete('/me', auth.requireUser, (req, res) => {
  for (const job of [...jobs.values()]) if (job.userId === req.user.id) removeJob(job);
  fs.rmSync(path.join(avatarDir, `${req.user.id}.jpg`), { force: true });
  auth.deleteUser(req.user.id);
  res.json({ ok: true });
});

app.get('/me/videos', auth.requireUser, (req, res) => {
  const list = [...jobs.values()]
    .filter((j) => j.userId === req.user.id && j.status === 'done')
    .sort((a, b) => (b.renderedAt ?? b.createdAt) - (a.renderedAt ?? a.createdAt))
    .map((j) => ({
      id: j.id,
      title: j.title || 'Video',
      duration: j.outputDuration ?? j.duration,
      createdAt: j.renderedAt ?? j.createdAt,
      width: j.width,
      height: j.height,
      videoUrl: `/jobs/${j.id}/video`,
      thumbUrl: `/jobs/${j.id}/thumb`,
    }));
  res.json({ videos: list });
});

// ---------- script ----------

// A person rarely needs more than a few splits; this only stops runaway use of the paid API.
const SPLITS_PER_HOUR = 30;
const splits = new Map(); // user id -> times

app.post('/script/split', auth.requireUser, h(async (req, res) => {
  if (!req.user.script_consent_at) throw new HttpError(403, 'Avval matn yuborishga rozilik bering.', 'consent_required');
  const text = String(req.body?.text ?? '').trim();
  if (!text) throw new HttpError(400, 'Ssenariy matnini yozing.');
  if (text.length > MAX_CHARS) throw new HttpError(400, `Matn juda uzun (ko‘pi bilan ${MAX_CHARS} belgi).`);
  if (!process.env.OPENAI_API_KEY) throw new HttpError(503, 'AI xizmati hozircha ishlamayapti. Paragraflar bo‘yicha bo‘ling.');
  const recent = (splits.get(req.user.id) ?? []).filter((t) => Date.now() - t < 3600 * 1000);
  if (recent.length >= SPLITS_PER_HOUR) throw new HttpError(429, 'Juda ko‘p urinish. Birozdan keyin qayta urinib ko‘ring.');
  splits.set(req.user.id, [...recent, Date.now()]);

  const scenes = await splitScript(text).catch((err) => {
    console.error('script split failed', err);
    return null;
  });
  if (!scenes) throw new HttpError(502, 'AI matnni bo‘la olmadi. Qayta urinib ko‘ring yoki paragraflar bo‘yicha bo‘ling.');
  res.json({ scenes });
}));

// ---------- jobs ----------

function requireConsent(req, res, next) {
  if (!req.user.ai_consent_at) return next(new HttpError(403, 'Avval audio yuborishga rozilik bering.', 'consent_required'));
  next();
}

// 1) Upload a video -> starts transcription.
app.post('/jobs', auth.requireUser, requireConsent, upload.single('video'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'video file is required (field "video")' });
  const id = req.jobId;
  const job = {
    id,
    userId: req.user.id,
    status: 'transcribing',
    language: req.body.language || 'auto',
    montage: req.body.montage === '1',
    dir: path.dirname(req.file.path),
    input: req.file.path,
    words: [],
    error: null,
    createdAt: Date.now(),
  };
  jobs.set(id, job);
  save(job);
  res.status(201).json(publicJob(job));

  await transcribeJob(job);
});

// Scenes ("Ssenariy rejimi"): create an empty job, upload each take to it, then join them.
app.post('/jobs/scenes', auth.requireUser, requireConsent, (req, res) => {
  const id = crypto.randomUUID();
  const dir = path.join(DATA_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  const job = {
    id, userId: req.user.id, status: 'uploading', language: req.body?.language || 'auto', dir, words: [], error: null, createdAt: Date.now(),
  };
  jobs.set(id, job);
  save(job);
  res.status(201).json(publicJob(job));
});

function uploadingJob(req, res, next) {
  if (req.job.status !== 'uploading') return next(new HttpError(409, 'Bu video allaqachon yasalmoqda.'));
  next();
}

app.post('/jobs/:id/takes', auth.requireUser, ownJob, uploadingJob, takeUpload.single('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'video file is required (field "video")' });
  res.status(201).json({ takeId: req.file.filename });
});

// { takes: [takeId, …] } in scene order -> assembling -> transcribing -> transcribed.
app.post('/jobs/:id/assemble', auth.requireUser, requireConsent, ownJob, uploadingJob, async (req, res) => {
  const job = req.job;
  const takes = req.body?.takes;
  const takesDir = path.join(job.dir, 'takes');
  if (!Array.isArray(takes) || !takes.length) return res.status(400).json({ error: 'Kamida bitta sahna kerak.' });
  if (takes.length > MAX_TAKES) return res.status(400).json({ error: `Ko‘pi bilan ${MAX_TAKES} ta sahna qo‘shish mumkin.` });
  const files = takes.map((t) => path.join(takesDir, path.basename(String(t))));
  if (!files.every((f) => fs.existsSync(f) && fs.statSync(f).isFile())) return res.status(400).json({ error: 'Sahna topilmadi, qaytadan yuklang.' });

  // Apps from before the montage expect the silence around every scene to be gone already.
  const montage = req.body?.montage === true;
  Object.assign(job, { status: 'assembling', progress: 0, montage });
  save(job);
  res.json(publicJob(job));

  const started = Date.now();
  try {
    const input = path.join(job.dir, 'input.mp4');
    const { scenes } = await composeTakes(files, input, (p) => (job.progress = p), { trim: !montage });
    Object.assign(job, { status: 'transcribing', input, scenes, progress: undefined });
    console.log(`[${job.id}] ${files.length} scenes joined in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } catch (err) {
    console.error(`[${job.id}] assembling failed`, err);
    Object.assign(job, { status: 'error', error: err.message.split('\n')[0] });
  }
  fs.rmSync(takesDir, { recursive: true, force: true }); // the joined video replaces the takes
  save(job);
  if (job.status === 'transcribing') await transcribeJob(job);
});

async function transcribeJob(job) {
  try {
    Object.assign(job, await probe(job.input));
    const audio = path.join(job.dir, 'audio.mp3');
    await extractAudio(job.input, audio);
    const result = await transcribe(audio, job.language);
    const montage = job.montage ? await analyse(job, result.words) : undefined;
    const title = result.words.slice(0, 6).map((w) => w.word).join(' ');
    Object.assign(job, { status: 'transcribed', text: result.text, title, detectedLanguage: result.language, words: result.words, analysis: montage });
  } catch (err) {
    console.error(`[${job.id}] transcription failed`, err);
    Object.assign(job, { status: 'error', error: err.message.split('\n')[0] });
  }
  save(job);
}

// What the montage needs to know. Losing any of it only makes the montage simpler, never fails the video.
async function analyse(job, words) {
  const scenes = job.scenes ?? [{ start: 0, end: job.duration }];
  const allowed = auth.hasMontageConsent(job.userId) && process.env.OPENAI_API_KEY;
  const failed = (what) => (err) => console.error(`[${job.id}] ${what} failed`, err.message);
  const [speech, moments] = await Promise.all([
    job.hasAudio ? findSpeech(job.input, scenes).catch(failed('finding speech')) : [],
    allowed ? findMoments(words, scenes).catch(failed('AI montage')) : undefined,
  ]);
  return { speech: speech ?? [], drops: moments?.drops ?? [], zooms: moments?.zooms ?? [], ai: !!moments };
}

app.get('/jobs/:id', auth.requireUser, ownJob, (req, res) => res.json(publicJob(req.job)));

app.delete('/jobs/:id', auth.requireUser, ownJob, (req, res) => {
  removeJob(req.job);
  res.json({ ok: true });
});

// Source video, read by the renderer and by the app when re-opening a project.
app.get('/jobs/:id/input', mediaAccess, (req, res) => {
  if (!req.job.input) return res.status(404).json({ error: 'video not ready' });
  res.sendFile(req.job.input);
});

async function toJpeg(file) {
  const jpg = file.replace(/\.hei[cf]$/i, '.jpg');
  if (!fs.existsSync(jpg)) {
    const output = await heicConvert({ buffer: fs.readFileSync(file), format: 'JPEG', quality: 0.9 });
    fs.writeFileSync(jpg, Buffer.from(output));
  }
  return jpg;
}

// Overlays added before HEIC conversion existed may still point at a .heic file.
async function ensureDrawable(job, src) {
  if (!/\.hei[cf]$/i.test(src)) return src;
  const file = path.join(job.dir, 'assets', path.basename(src));
  if (!fs.existsSync(file)) return src;
  return src.replace(/[^/]+$/, path.basename(await toJpeg(file)));
}

app.post('/jobs/:id/assets', auth.requireUser, ownJob, assetUpload.single('file'), h(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file is required (field "file")' });
  let name = req.file.filename;
  // iPhone photos may arrive as HEIC, which the export renderer (Chrome) can't draw.
  if (/\.hei[cf]$/i.test(name)) {
    name = path.basename(await toJpeg(req.file.path));
    fs.rmSync(req.file.path);
  }
  res.status(201).json({ src: `/jobs/${req.params.id}/assets/${name}` });
}));

// Music library. Without a key the list is empty and the app offers only the phone's own files.
app.get('/music', auth.requireUser, h(async (req, res) => res.json({ collections: library.enabled ? await library.collections() : [] })));
app.get('/music/tracks', auth.requireUser, h(async (req, res) => {
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  res.json({ tracks: await library.tracks({ collection: text(req.query.collection), term: text(req.query.term) }) });
}));
app.get('/music/tracks/:track/preview', auth.requireUser, h(async (req, res) => res.json(await library.preview(req.params.track, req.user.id))));
app.post('/jobs/:id/music', auth.requireUser, ownJob, h(async (req, res) => {
  const dir = path.join(req.job.dir, 'assets');
  fs.mkdirSync(dir, { recursive: true });
  const { file, start } = await library.download(String(req.body?.trackId ?? ''), req.user.id, dir);
  res.status(201).json({ src: `/jobs/${req.job.id}/assets/${file}`, start });
}));

app.get('/jobs/:id/assets/:file', mediaAccess, (req, res) => {
  const file = path.join(req.job.dir, 'assets', path.basename(req.params.file));
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'asset not found' });
  res.sendFile(file);
});

// 2) Export: render the edited phrases with the chosen (already resolved) style.
// Phrases and overlays arrive already shifted to the trimmed timeline (0 = trim.start).
app.post('/jobs/:id/render', auth.requireUser, ownJob, async (req, res) => {
  const job = req.job;
  if (job.status === 'transcribing' || job.status === 'rendering' || !job.width) {
    return res.status(409).json({ error: `job is ${job.status}` });
  }
  const { phrases, style, overlays = [] } = req.body || {};
  const trim = {
    start: Math.max(0, Number(req.body?.trim?.start) || 0),
    end: Math.min(job.duration, Number(req.body?.trim?.end) || job.duration),
  };
  // The montage: ranges of the source, in order. Older apps send only a trim.
  const sent = Array.isArray(req.body?.clips) ? req.body.clips.slice(0, MAX_CLIPS) : null;
  const clips = placeClips(
    (sent ?? [trim])
      .map((c, i) => ({
        id: String(i), start: Math.max(0, Number(c?.start) || 0), end: Math.min(job.duration, Number(c?.end) || 0),
        zoom: ['punch', 'slow'].includes(c?.zoom) ? c.zoom : 'none', transition: isEffect(c?.transition) ? c.transition : 'none',
      }))
      .filter((c) => c.end - c.start > 0.05),
    job.fps,
  );
  const duration = editLength(clips);
  const effects = { intro: isEffect(req.body?.effects?.intro) ? req.body.effects.intro : 'none', outro: isEffect(req.body?.effects?.outro) ? req.body.effects.outro : 'none' };
  if (duration < 0.5) return res.status(400).json({ error: 'trim is too short' });
  if (!Array.isArray(phrases) || !style?.font) return res.status(400).json({ error: 'phrases and style are required' });
  const transition = {
    mode: TRANSITION_MODES.includes(req.body?.transition?.mode) ? req.body.transition.mode : 'none',
  };

  Object.assign(job, { status: 'rendering', progress: 0, error: null });
  res.json(publicJob(job));

  const output = path.join(job.dir, 'output.mp4');
  const started = Date.now();
  const sound = path.join(job.dir, 'sound.wav');
  const voice = path.join(job.dir, 'voice.wav');
  const song = req.body?.music?.src ? path.join(job.dir, 'assets', path.basename(String(req.body.music.src))) : null;
  const number = (v, min, max) => Math.min(max, Math.max(min, Number(v) || 0));
  const internal = (p) => `http://localhost:${PORT}${p}?k=${INTERNAL_KEY}`;
  try {
    const hasAudio = (await probe(job.input)).hasAudio;
    if (hasAudio) await cutAudio(job.input, clips, song ? voice : sound);
    if (song) {
      const info = await probe(song).catch(() => ({}));
      if (!info.hasAudio) throw new Error('Musiqa faylini o‘qib bo‘lmadi. Boshqasini tanlang.');
      await mixMusic(hasAudio ? voice : null, song, {
        volume: number(req.body.music.volume, 0, 1), start: number(req.body.music.start, 0, Math.max(0, info.duration - 1)),
        duration, fadeIn: MUSIC_FADE_IN, fadeOut: MUSIC_FADE_OUT,
      }, sound);
    }
    await renderCaptioned({
      output,
      inputProps: {
        videoSrc: internal(`/jobs/${job.id}/input`),
        width: job.width,
        height: job.height,
        fps: job.fps,
        duration,
        audioSrc: hasAudio || song ? internal(`/jobs/${job.id}/sound`) : undefined,
        clips,
        effects,
        phrases,
        style,
        overlays: await Promise.all(overlays.map(async (o) => ({ ...o, src: o.src ? internal(await ensureDrawable(job, o.src)) : undefined }))),
        transition,
      },
      onProgress: (p) => (job.progress = p),
    });
    await makeThumbnail(output, path.join(job.dir, 'thumb.jpg')).catch((err) => console.error(`[${job.id}] thumbnail failed`, err));
    Object.assign(job, {
      status: 'done', progress: 1, videoUrl: `/jobs/${job.id}/video`, renderedAt: Date.now(), outputDuration: duration,
    });
    const track = library.trackOf(req.body?.music?.src);
    if (track && !job.reportedTracks?.includes(track)) {
      library.reportExport(track, job.userId).then(
        () => { job.reportedTracks = [...(job.reportedTracks ?? []), track]; save(job); },
        (err) => console.error(`[${job.id}] music report failed: ${err.message}`),
      );
    }
    console.log(`[${job.id}] rendered in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } catch (err) {
    console.error(`[${job.id}] render failed`, err);
    Object.assign(job, { status: 'error', error: err.message.split('\n')[0] });
  }
  for (const f of [sound, voice]) fs.rmSync(f, { force: true });
  save(job);
});

app.get('/jobs/:id/sound', mediaAccess, (req, res) => {
  const file = path.join(req.job.dir, 'sound.wav');
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'sound not ready' });
  res.sendFile(file);
});

app.get('/jobs/:id/video', mediaAccess, (req, res) => {
  const file = path.join(req.job.dir, 'output.mp4');
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'video not ready' });
  res.sendFile(file);
});

app.get('/jobs/:id/thumb', mediaAccess, (req, res) => {
  const file = path.join(req.job.dir, 'thumb.jpg');
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'no thumbnail' });
  res.sendFile(file);
});

// Always answer with JSON so the app can show a readable message.
app.use((err, req, res, next) => {
  if (req.jobId && !jobs.has(req.jobId)) fs.rmSync(path.join(DATA_DIR, req.jobId), { recursive: true, force: true });
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Fayl juda katta. Qisqaroq video tanlang.' });
  }
  if (!(err instanceof HttpError)) console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Server xatosi', code: err.code });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Caption backend on http://localhost:${PORT}`);
  getBundle().then(() => console.log('Remotion bundle ready'), (err) => console.error('Remotion bundle failed', err));
});
