const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMusicLibrary, trackOf } = require('../src/musicLibrary');

const ID = '2ca09b07-1ee3-4386-92c4-374305eae128';
const other = (n) => ID.replace(/^2ca09b0./, `2ca09b0${n}`);
const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const expires = () => new Date(Date.now() + 86400_000).toISOString();

function fake(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    const hit = Object.entries(routes).find(([part]) => url.includes(part));
    return hit ? hit[1](url) : reply({}, 404);
  };
  return { fetch, count: (part) => calls.filter((c) => c.url.includes(part)).length, calls };
}

test('a song is paid for once and saved with its best part', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'music-'));
  try {
    const api = fake({
      '/download': () => reply({ url: 'https://cdn.example/song.mp3', expires: expires() }),
      '/highlights': () => reply({ highlights: [{ from: 38000, to: 68000 }] }),
      'cdn.example': () => reply('mp3 bytes'),
    });
    const lib = createMusicLibrary({ apiKey: 'test-key', fetch: api.fetch });
    const a = await lib.download(ID, 'user-1', dir);
    assert.deepEqual(a, { file: `es-${ID}.mp3`, start: 38 });
    assert.equal(fs.readFileSync(path.join(dir, a.file), 'utf8'), 'mp3 bytes');
    assert.deepEqual(fs.readdirSync(dir), [a.file], 'no half-written files stay');
    await lib.download(ID, 'user-1', dir);
    fs.rmSync(path.join(dir, a.file));
    await lib.download(ID, 'user-2', dir); // another video: the same link still works
    assert.equal(api.count('/download'), 1);
    const sent = api.calls.find((c) => c.url.includes('/download')).init.headers;
    assert.equal(sent.authorization, 'Bearer test-key');
    assert.ok(!sent['x-partner-user-id'].includes('user-1'), 'the user stays anonymous');
    assert.equal(api.calls.find((c) => c.url.includes('cdn.example')).init.headers, undefined, 'the key is not sent to the file host');
    assert.equal(trackOf(`/jobs/x/assets/${a.file}`), ID);
    assert.equal(trackOf('/jobs/x/assets/my song.mp3'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the daily limit counts only what was paid for, per user', async () => {
  let fail = true;
  const api = fake({ '/stream': () => (fail ? reply({}, 404) : reply({ url: 'https://cdn.example/a.m3u8', expires: expires() })) });
  const lib = createMusicLibrary({ apiKey: 'k', fetch: api.fetch, previewsPerDay: 2 });
  await assert.rejects(lib.preview(other(1), 'u'), { status: 404 });
  fail = false;
  await lib.preview(other(1), 'u');
  await lib.preview(other(1), 'u'); // same link again: free
  await lib.preview(other(2), 'u');
  await assert.rejects(lib.preview(other(3), 'u'), { status: 429 });
  await lib.preview(other(3), 'someone else');
});

test('lists hide songs that cannot be used; bad ids never reach the service', async () => {
  const song = { id: ID, title: 'A', mainArtists: ['B'], featuredArtists: ['C'], length: 100, images: {} };
  const api = fake({ '/search': () => reply({ tracks: [song, { ...song, isExplicit: true }, { ...song, isPreviewOnly: true }] }) });
  const lib = createMusicLibrary({ apiKey: 'k', fetch: api.fetch });
  assert.deepEqual(await lib.tracks({ term: 'happy' }), [{ id: ID, title: 'A', artist: 'B, C', length: 100, image: null }]);
  await assert.rejects(async () => lib.tracks({ collection: '../usage' }), { status: 400 });
  await assert.rejects(async () => lib.preview('../../x', 'u'), { status: 400 });
  await assert.rejects(async () => lib.download('../../x', 'u', '/tmp'), { status: 400 });
  assert.equal(api.calls.length, 1);
  assert.equal(createMusicLibrary({ apiKey: '' }).enabled, false);
});

test('running out of credits is told in plain words', async () => {
  const api = fake({ '/stream': () => reply({ message: 'Out of credits' }, 402) });
  await assert.rejects(createMusicLibrary({ apiKey: 'k', fetch: api.fetch }).preview(ID, 'u'), { status: 503, code: 'music_limit' });
});
