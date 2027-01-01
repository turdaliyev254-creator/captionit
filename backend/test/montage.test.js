const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findMoments, findSpeech, cutAudio, mixMusic, checkAnswer, numbered } = require('../src/montage');
const { parseSilences } = require('../src/compose');
const { ffmpeg, probe } = require('../src/media');

const words = ['men', 'bugun', 'men', 'bugun', 'keldim'].map((word, i) => ({ word, start: i, end: i + 0.5 }));

test('numbers the words and marks pauses and scenes for the AI', () => {
  assert.equal(numbered(words.slice(0, 3), [{ start: 0, end: 1.8 }, { start: 1.8, end: 5 }]), '0:men [pause 0.5] 1:bugun [scene] 2:men');
});

test('ignores impossible, overlapping and excessive answers', () => {
  const bad = { drops: [{ from: -1, to: 2, reason: 'repeat' }, { from: 0, to: 1, reason: 'repeat' }, { from: 1, to: 2, reason: 'filler' }, { from: 4, to: 9, reason: 'filler' }], zooms: [{ from: 3, to: 2 }] };
  assert.deepEqual(checkAnswer(bad, 5), { drops: [{ from: 0, to: 1, reason: 'repeat' }], zooms: [] });
  assert.deepEqual(checkAnswer({ drops: [{ from: 0, to: 3, reason: 'repeat' }] }, 5).drops, []);
  assert.deepEqual(checkAnswer(null, 5), { drops: [], zooms: [] });
});

test('very short speech is not sent to the AI', async () => {
  await findMoments(words.slice(0, 2), [], () => assert.fail('asked'));
  assert.equal((await findMoments(words, [], async () => ({ drops: [{ from: 0, to: 1, reason: 'repeat' }], zooms: [] }))).drops.length, 1);
});

test('measures sound per scene and cuts it exactly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'montage-test-'));
  try {
    // A loud scene with a tone at 1-2 s, then a quiet one with a tone at 5-6 s.
    const input = path.join(dir, 'in.mp4');
    await ffmpeg([
      '-y', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=8', '-f', 'lavfi', '-i', 'anoisesrc=a=0.0005:r=48000:d=8',
      '-filter_complex', "[0]volume='between(t,1,2)+0.1*between(t,5,6)':eval=frame[t];[t][1]amix=2:normalize=0", '-c:a', 'aac', input,
    ]);
    const speech = await findSpeech(input, [{ start: 0, end: 4 }, { start: 4, end: 8 }]);
    assert.equal(speech.length, 2);
    [1, 2, 5, 6].forEach((t, i) => assert.ok(Math.abs([speech[0].start, speech[0].end, speech[1].start, speech[1].end][i] - t) < 0.06));

    const output = path.join(dir, 'out.wav');
    await cutAudio(input, [{ start: 0.5, end: 2.5 }, { start: 4.9, end: 6.1 }, { start: 7.5, end: 8.5 }], output);
    assert.ok(Math.abs((await probe(output)).duration - 4.2) < 0.001, 'exact length, even past the end of the sound');
    const log = await ffmpeg(['-i', output, '-af', 'silencedetect=noise=-50dB:d=0.05', '-f', 'null', '-']);
    const ends = parseSilences(log, 4.2).map((s) => s.end);
    // Music: shorter than the video, so it repeats; it ends in a fade.
    const song = path.join(dir, 'song.mp3');
    await ffmpeg(['-y', '-f', 'lavfi', '-i', 'sine=880:d=1.5', song]);
    const mixed = path.join(dir, 'mixed.wav');
    const level = async (file, from, length) =>
      Number((await ffmpeg(['-ss', String(from), '-t', String(length), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'])).match(/mean_volume: (-?[\d.]+|-inf)/)[1]);
    for (const voice of [output, null]) {
      await mixMusic(voice, song, { volume: 0.5, start: 0.5, duration: 4.2, fadeIn: 0.3, fadeOut: 1 }, mixed);
      assert.ok(Math.abs((await probe(mixed)).duration - 4.2) < 0.03, 'the music does not change the length');
      assert.ok((await level(mixed, 1.7, 0.3)) > -35, 'music plays on after the song ended once');
      assert.ok((await level(mixed, 4.1, 0.08)) < (await level(mixed, 2.9, 0.2)) - 10, 'fades out');
    }
    assert.ok(Math.abs(ends[0] - 0.5) < 0.03 && Math.abs(ends[1] - 2.1) < 0.03, String(ends));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
