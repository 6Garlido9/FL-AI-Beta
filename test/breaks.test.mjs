import test from 'node:test';
import assert from 'node:assert/strict';
import { guessBars, prepareBreak, restoreBreak, breakRhythm, followBreak, mixBreak, addBreakLane } from '../public/breaks.mjs';
import { makeOfflineSketch } from '../public/music-core.mjs';
import { renderPreview } from '../public/audio-engine.mjs';
import { hostSnapshot } from '../public/host.mjs';
import { arrangeSong } from '../public/song.mjs';

function example() {
  const pcm = new Float32Array(64000);
  for (const step of [0, 6, 11]) pcm.fill(.8, step * 4000, step * 4000 + 500);
  return prepareBreak({ duration: 2, sampleRate: 32000, length: pcm.length,
    numberOfChannels: 1, getChannelData: () => pcm }, 1);
}
const beat = () => makeOfflineSketch({ bars: 4, bpm: 165, seed: 'sync', genre: 'jungle', trackTypes: ['bass','drums','chords'] });

test('loop size estimate uses name or duration and survives saving', () => {
  assert.equal(guessBars(4,'break_120bpm.wav',85),2);
  assert.equal(guessBars(2,'break 2 bars.wav',120),2);
  assert.equal(guessBars(8,'loop.wav',120),4);
  const loop = example();
  assert.deepEqual(restoreBreak(loop.text).pcm,loop.pcm);
  assert.throws(() => restoreBreak('2:not audio'));
  assert.equal(restoreBreak(undefined),null);
});

test('break replaces all scheduled drum hits and follows tempo without accumulating drift', () => {
  const loop = example();
  for (const bpm of [110, 165, 173]) {
    const notes = Array.from({ length: 64 }, (_, i) => ({ startBeat: i*4, pitch: 36, velocity: 127 }));
    const project = { bpm, bars: 64, tracks: [{ role: 'drums', notes }] };
    const rate = 8000, framesPerBar = rate * 240 / bpm;
    const mix = renderPreview(project, rate, { breakLoop: loop, kick: new Float32Array(100).fill(-1) });
    for (const bar of [0,1,7,31,63]) {
      assert.ok(mix[Math.ceil(bar * framesPerBar)+1] > .4);
      assert.equal(mix[Math.floor((bar+.25)*framesPerBar)],0);
    }
  }
});

test('muted bars and section previews keep the original position in the break', () => {
  const loop = { bars: 2, pcm: Float32Array.of(.25,.25,-.25,-.25) };
  const out = new Float32Array(120);
  mixBreak(out, loop, 10, { notes: [{startBeat: 0},{startBeat:8}] }, 3, 1);
  assert.equal(out[0],-.25);
  assert.equal(out[40],0);
  assert.equal(out[80],-.25);
});

test('bass follows detected accents and native state routes a single loop with drum mix settings', () => {
  const loop = example();
  assert.deepEqual(breakRhythm(loop)[0].accents,[0,6,11]);
  const pattern = followBreak(beat(), loop);
  assert.deepEqual(pattern.tracks.find(t=>t.role==='bass').notes.slice(0,3).map(n=>n.startBeat),[0,1.5,2.75]);
  const song = arrangeSong(pattern, 'dance', 32, true);
  song.tracks.find(t=>t.role==='drums').mix = { volume: 75, pan: -50, solo: true };
  const [header,json] = hostSnapshot(song,pattern,true,'',loop.text).split('\n');
  assert.match(header,/^state:32 165 1 0 +loop 0.75 -0.5 [01]{32}$/);
  assert.equal(JSON.parse(json).breakAudio,loop.text);
  assert.ok(!JSON.parse(json).arrangement.breakAudio);
});

test('sync adds a missing drum lane without changing other parts or existing notes', () => {
  const project = beat();
  const loop = example();
  const before = structuredClone(project);
  addBreakLane(project, loop);
  assert.deepEqual(project, before);
  project.tracks = project.tracks.filter(t => t.role !== 'drums');
  const music = structuredClone(project.tracks);
  addBreakLane(project, loop);
  assert.deepEqual(project.tracks.slice(0,-1), music);
  assert.equal(project.tracks.at(-1).role, 'drums');
  assert.equal(project.tracks.at(-1).notes.length, 12);
});
