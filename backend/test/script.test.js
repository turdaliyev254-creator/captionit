const test = require('node:test');
const assert = require('node:assert');
const { cutLike, splitScript } = require('../src/script');

const SCRIPT = 'Salom, do‘stlar! Bugun gap — pul haqida.\n\nObuna bo‘ling 🙂';

test('cuts the original text, keeping its spelling even if the AI changed quotes or case', () => {
  assert.deepEqual(cutLike(SCRIPT, ["salom, do'stlar!", 'Bugun gap pul haqida.', "Obuna bo'ling"]), [
    'Salom, do‘stlar!', 'Bugun gap — pul haqida.', 'Obuna bo‘ling 🙂',
  ]);
});

test('rejects scenes with added, missing or reordered words', () => {
  assert.equal(cutLike(SCRIPT, ['Salom, do‘stlar!', 'Bugun gap — pul haqida.']), null);
  assert.equal(cutLike(SCRIPT, ['Bugun gap — pul haqida.', 'Salom, do‘stlar!', 'Obuna bo‘ling']), null);
});

test('asks again once when the AI changed the text, then gives up', async () => {
  const answers = [['boshqa matn'], [SCRIPT]];
  assert.deepEqual(await splitScript(SCRIPT, async () => answers.shift()), [SCRIPT]);
  assert.equal(await splitScript(SCRIPT, async () => ['boshqa matn']), null);
});
