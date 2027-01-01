// Licensed music from Epidemic Sound (https://developers.epidemicsound.com/docs/).
// The key stays on this server. Previews (Free plan) and downloads cost credits, so their links are
// reused until they expire and every user has a daily limit.
const crypto = require('crypto');
const fs = require('fs');
const { HttpError } = require('./auth');

const API = 'https://api.epidemicsound.com';
const HOUR = 3600_000; // the longest the terms allow track lists to be cached
// Shown in this order; collections missing from the catalogue are left out.
const COLLECTIONS = [
  ['Trending on TikTok', 'TikTok trend'], ['Now Trending', 'Hozir trendda'], ['Viral Reels', 'Viral Reels'],
  ['Lifestyle Vlog', 'Vlog'], ['Badass Ads', 'Reklama'], ['Talks & Speeches', 'Gap ostiga'], ['Educational', 'Ta’lim'],
  ['Feelgood Trailers', 'Quvnoq'], ['Lofi Beats Essentials', 'Lofi'], ['High Intensity Training', 'Sport'],
  ['Cinematic Travel', 'Sayohat'], ['Relaxing Piano', 'Pianino'],
];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const FILE = /^es-([0-9a-f-]{36})\.mp3$/i;
const fileName = (trackId) => `es-${trackId}.mp3`;
const trackOf = (src) => String(src ?? '').split('/').pop().match(FILE)?.[1] ?? null;

function createMusicLibrary({ apiKey, fetch = globalThis.fetch, downloadsPerDay = 5, previewsPerDay = 40 }) {
  const cache = new Map(); // key -> { until, value: Promise }
  const used = new Map(); // "kind user day" -> count

  async function call(pathname, user, init = {}) {
    if (!apiKey) throw new HttpError(503, 'Musiqa kutubxonasi hozircha ulanmagan');
    let res;
    for (let attempt = 0; ; attempt++) {
      res = await fetch(API + pathname, {
        ...init,
        headers: {
          accept: 'application/json', authorization: `Bearer ${apiKey}`, ...init.headers,
          // Anonymous, but the same for every request of one person.
          ...(user ? { 'x-partner-user-id': crypto.createHash('sha256').update(`captionit:${user}`).digest('hex').slice(0, 32) } : {}),
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (![502, 503, 504].includes(res.status) || attempt === 2) break;
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
    }
    if (res.ok) return res.json().catch(() => ({}));
    console.error(`[music] ${pathname.split('?')[0]} -> ${res.status}`);
    if (res.status === 402) throw new HttpError(503, 'Musiqa kutubxonasining limiti tugadi. Telefondan musiqa tanlang.', 'music_limit');
    if (res.status === 404) throw new HttpError(404, 'Bu kuy endi mavjud emas');
    throw new HttpError(502, 'Musiqa kutubxonasi javob bermadi, qaytadan urinib ko‘ring');
  }

  // Requests for the same thing share one answer; failures are not kept.
  function cached(key, load, until = () => Date.now() + HOUR) {
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    if (cache.size > 1000) for (const [k, v] of cache) if (v.until < Date.now()) cache.delete(k);
    const entry = { until: Date.now() + 60_000, value: null };
    entry.value = load().then(
      (v) => { entry.until = until(v); return v; },
      (err) => { cache.delete(key); throw err; },
    );
    cache.set(key, entry);
    return entry.value;
  }

  // Runs a paid call, counting it against the user's day only when it succeeds.
  async function paid(kind, max, user, run) {
    const day = new Date().toISOString().slice(0, 10);
    const key = `${kind} ${user} ${day}`;
    if ((used.get(key) ?? 0) >= max) throw new HttpError(429, 'Bugungi musiqa limiti tugadi. Ertaga yana urinib ko‘ring yoki telefondan tanlang.', 'music_limit');
    for (const k of used.keys()) if (!k.endsWith(day)) used.delete(k);
    used.set(key, (used.get(key) ?? 0) + 1);
    try {
      return await run();
    } catch (err) {
      used.set(key, used.get(key) - 1);
      throw err;
    }
  }

  const link = (kind, max, trackId, user, pathname) => {
    if (!UUID.test(trackId)) throw new HttpError(400, 'Kuy topilmadi');
    return cached(`${kind} ${trackId}`, () => paid(kind, max, user, () => call(pathname, user)),
      (v) => (Date.parse(v.expires) || Date.now() + HOUR) - 5 * 60_000); // a little early: the player still has to load it
  };

  const publicTrack = (t) => ({
    id: t.id, title: t.title, artist: [...(t.mainArtists ?? []), ...(t.featuredArtists ?? [])].join(', '),
    length: t.length, image: t.images?.XS ?? t.images?.default ?? null,
  });
  const usable = (tracks) => (tracks ?? []).filter((t) => !t.isPreviewOnly && !t.isExplicit).map(publicTrack);

  return {
    enabled: !!apiKey,
    trackOf,
    collections: () => cached('collections', async () => {
      const found = new Map();
      for (let offset = 0; offset < 400 && found.size < COLLECTIONS.length; offset += 20) {
        const page = (await call(`/v0/collections?excludeField=tracks&limit=20&offset=${offset}`)).collections ?? [];
        for (const c of page) if (COLLECTIONS.some(([name]) => name === c.name)) found.set(c.name, c.id);
        if (page.length < 20) break;
      }
      return COLLECTIONS.filter(([name]) => found.has(name)).map(([name, label]) => ({ id: found.get(name), name: label }));
    }),
    tracks({ collection, term }) {
      if (term) {
        const q = new URLSearchParams({ term: String(term).slice(0, 200), limit: '40' });
        return cached(`search ${q}`, async () => usable((await call(`/v0/tracks/search?${q}`)).tracks));
      }
      if (!UUID.test(collection ?? '')) throw new HttpError(400, 'To‘plam topilmadi');
      return cached(`collection ${collection}`, async () => usable((await call(`/v0/collections/${collection}?limit=60`)).tracks));
    },
    preview: async (trackId, user) => ({ url: (await link('preview', previewsPerDay, trackId, user, `/v0/tracks/${trackId}/stream`)).url }),
    // Saves the song into dir and finds its best part. Picking it again for the same video is free.
    async download(trackId, user, dir) {
      if (!UUID.test(trackId)) throw new HttpError(400, 'Kuy topilmadi');
      const name = fileName(trackId.toLowerCase());
      const file = `${dir}/${name}`;
      const best = cached(`best ${trackId}`, async () => ((await call(`/v0/tracks/${trackId}/highlights?duration=30`)).highlights?.[0]?.from ?? 0) / 1000).catch(() => 0);
      if (!fs.existsSync(file)) {
        const { url } = await link('download', downloadsPerDay, trackId, user, `/v0/tracks/${trackId}/download?format=mp3&quality=normal`);
        const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
        if (!res.ok) throw new HttpError(502, 'Kuy yuklanmadi, qaytadan urinib ko‘ring');
        const part = `${file}.${crypto.randomUUID()}.part`;
        try {
          fs.writeFileSync(part, Buffer.from(await res.arrayBuffer()));
          fs.renameSync(part, file);
        } finally {
          fs.rmSync(part, { force: true });
        }
      }
      return { file: name, start: await best };
    },
    // The licence asks to be told when a finished video contains a song.
    reportExport: (trackId, user) => call('/v0/usage', user, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eventType: 'EXPORTED', platform: 'LOCAL', trackIds: [trackId] }),
    }),
  };
}

module.exports = { createMusicLibrary, trackOf };
