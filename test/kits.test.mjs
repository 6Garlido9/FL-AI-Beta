import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav } from '../public/wav.mjs';
import { checkWav, guessSlot, chop, encodeKit, decodeKit } from '../public/kits.mjs';
import { makeOfflineSketch, sanitiseProject } from '../public/music-core.mjs';
import { hostSnapshot } from '../public/host.mjs';
import { renderPreview } from '../public/audio-engine.mjs';

test('packs recognize common names and leave loops for slicing', () => {
  for (const [file, pad] of Object.entries({
    '01_Kick03.wav': 'kick', 'SD-22.WAV': 'snare', 'MyClap5.wav': 'clap',
    'HH_32.wav': 'hat', 'OpenHat-1.wav': 'open', 'Toms/hit.wav': 'tom'
  })) assert.equal(guessSlot(file), pad);
  assert.equal(guessSlot('Snare_loop_145bpm.wav'), undefined);
  assert.equal(guessSlot('unknown.wav'), undefined);
});

test('slices isolate the chosen region, downmix channels and reject invalid ranges', () => {
  const pcm = new Float32Array(800);
  pcm.fill(.8, 200, 300);
  const buffer = { length: 800, sampleRate: 1000, numberOfChannels: 2,
    getChannelData: c => c === 0 ? pcm : new Float32Array(800) };
  assert.ok(Math.abs(chop(buffer, 8, 2)[0] - .4) < .001);
  assert.equal(chop(buffer, 8, 2).at(-1), 0);
  assert.ok(chop(buffer, 8, 1).every(x => x === 0));
  assert.throws(() => chop(buffer, 8, 8));
  assert.throws(() => chop({ ...buffer, length: 4000 }));
});

test('kit state round trips with correct slot order, duration and polarity', () => {
  const kick = Float32Array.of(1, -1, 0);
  assert.equal(encodeKit({ kick }, 44100), '7fff80010000:::::');
  const kit = encodeKit({ kick, hat: new Float32Array(48000).fill(.25) }, 48000);
  const saved = decodeKit(kit, 48000);
  assert.equal(saved.hat.length, 48000);
  assert.ok(saved.kick[1] < 0 && saved.hat[30] > .24);
  for (const text of ['x:::::', '1:::','eeee:::::ffff:', '0000'.repeat(132301)+':::::'])
    assert.throws(() => decodeKit(text, 48000));
});

test('Jungle kits reach the preview and host snapshot without losing notes or leaking settings', () => {
  const project = makeOfflineSketch({ bars: 8, bpm: 165, trackTypes: ['drums'], genre: 'jungle', seed: 'pack' });
  assert.deepEqual(sanitiseProject(project), project);
  const kit = encodeKit({ kick: Float32Array.of(.6, -.2) }, 44100);
  const snapshot = hostSnapshot({ ...project, apiKey: 'secret' }, null, true, kit);
  assert.ok(snapshot.includes('\n{"kit":"' + kit + '"'));
  assert.ok(!snapshot.includes('secret'));
  assert.equal(JSON.parse(snapshot.split('\n')[1]).kit, kit);
  assert.notDeepEqual(renderPreview(project, 44100, decodeKit(kit, 44100)).slice(0,128),
    renderPreview(project, 44100).slice(0,128));
});

test('WAV metadata is checked against duration and complete audio before decoding', async () => {
  const audio = new Float32Array(32000).fill(.25);
  const wav = await encodeWav(audio, audio, 16000).arrayBuffer();
  assert.equal(checkWav(wav, 3, 48000), 2);
  assert.throws(() => checkWav(wav, 1, 48000), /shorter/);
  assert.throws(() => checkWav(wav.slice(0, -1), 3, 48000), /complete/);
  assert.throws(() => checkWav(new ArrayBuffer(16), 3, 48000), /complete/);
});
