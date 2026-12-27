import test from 'node:test';
import assert from 'node:assert/strict';
import { makeOfflineSketch, sanitiseProject, styles, buildMidi } from '../public/music-core.mjs';
import { drumSample, renderPreview } from '../public/audio-engine.mjs';

const request = { seed: 'night', bars: 8, key: 'G#', bpm: 145, swing: 28,
  trackTypes: ['melody', 'bass', 'chords', 'drums'] };
const drums = project => project.tracks.find(track => track.role === 'drums');

test('genre prompts select nine distinct grooves, with manual override', () => {
  const grooves = new Set();
  for (const [genre, style] of Object.entries(styles)) {
    const project = makeOfflineSketch({ ...request, prompt: 'A ' + style.name + ' beat' });
    assert.equal(project.genre, genre);
    grooves.add(JSON.stringify(drums(project).notes.map(n => [n.startBeat, n.pitch])));
  }
  assert.equal(grooves.size, 9);
  assert.equal(makeOfflineSketch({ ...request, genre: 'trap', prompt: 'techno' }).genre, 'trap');
});

test('same seed reproduces MIDI and solo parts, while locks survive reroll', () => {
  const a = makeOfflineSketch(request);
  assert.deepEqual(buildMidi(a), buildMidi(makeOfflineSketch(request)));
  assert.deepEqual(drums(a), drums(makeOfflineSketch({ ...request, trackTypes: ['drums'] })));
  const b = makeOfflineSketch({ ...request, seed: 'day' }, a, ['drums']);
  assert.deepEqual(drums(a), drums(b));
  assert.notDeepEqual(a.tracks.at(-1), b.tracks.at(-1));
  assert.throws(() => makeOfflineSketch({ ...request, bars: 1 }, a, ['drums']), /Unlock/);
});

test('dense eight-bar kits survive JSON save and reopen without truncation', () => {
  const project = makeOfflineSketch({ ...request, genre: 'techno' });
  assert.ok(drums(project).notes.length > 96);
  const reopened = sanitiseProject(JSON.parse(JSON.stringify({ arrangement: project })));
  assert.deepEqual(reopened, project);
});

test('kick has a lower spectral centre than the hats, and open hats ring longer', () => {
  const [kick, closed, open] = ['kick', 'hat', 'open'].map(slot => drumSample(slot, 'trap', 44100));
  const crossings = data => data.slice(1, 4410).reduce((n, x, i) => n + (x * data[i] < 0), 0);
  assert.ok(crossings(closed) > crossings(kick) * 5);
  assert.ok(open.slice(closed.length).some(x => Math.abs(x) > .01));
});

test('all kits render finite, audible, peak-limited loops of the requested length', () => {
  for (const genre of Object.keys(styles)) {
    const project = makeOfflineSketch({ ...request, bars: 1, genre });
    const data = renderPreview(project, 44100);
    assert.equal(data.length, Math.ceil(44100 * 240 / project.bpm));
    assert.ok(data.every(x => Number.isFinite(x) && Math.abs(x) < .95));
    assert.ok(data.some(x => Math.abs(x) > .4));
  }
});

test('sample replacement affects the chosen voice without changing MIDI', () => {
  const project = makeOfflineSketch({ ...request, genre: 'house', trackTypes: ['drums'] });
  const original = buildMidi(project);
  const normal = renderPreview(project, 44100);
  const custom = renderPreview(project, 44100, { kick: new Float32Array(10) });
  assert.notDeepEqual(normal.slice(0, 1000), custom.slice(0, 1000));
  assert.deepEqual(buildMidi(project), original);
});
