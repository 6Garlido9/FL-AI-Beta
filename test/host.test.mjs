import test from 'node:test';
import assert from 'node:assert/strict';
import { trackRoutes, dragMessage, hostSnapshot } from '../public/host.mjs';
import { makeOfflineSketch, buildMidi } from '../public/music-core.mjs';
import { arrangeSong } from '../public/song.mjs';

const pattern = makeOfflineSketch({ bars: 4, bpm: 142, genre: 'trap', key: 'G',
  seed: 'host-test', trackTypes: ['melody','bass','chords','drums'] });

test('native score represents audible parts while recall keeps all notes and no API credentials', () => {
  const song = arrangeSong(pattern, 'dance', 64);
  song.apiKey = 'do-not-serialize';
  const drums = song.tracks.find(track => track.role === 'drums');
  drums.mix = { volume: 75, pan: -65, solo: true, mute: false };
  const msg = hostSnapshot(song, pattern, true);
  assert.ok(!msg.includes(song.apiKey));
  const [line, state] = msg.slice(6).split('\n');
  const [bars, bpm, sync, count, ...events] = line.split(' ').map(Number);
  assert.deepEqual([bars,bpm,sync,count],[64,142,1,drums.notes.length]);
  assert.equal(events.length, count * 6);
  assert.equal(events[3], 3);
  assert.equal(events[5], -.65);
  const loaded = JSON.parse(state);
  assert.deepEqual(buildMidi(loaded.arrangement),buildMidi(song));
  assert.deepEqual(loaded.pattern,pattern);
});

test('drag-out supports one part or the full MIDI arrangement', () => {
  for (const part of ['all','1']) {
    const data = dragMessage(pattern,part);
    const tracks = part === 'all' ? pattern.tracks : [pattern.tracks[1]];
    assert.equal(data.slice(0,5),'midi:');
    assert.deepEqual(Buffer.from(data.slice(5),'hex'),Buffer.from(buildMidi({ ...pattern, tracks })));
  }
});

test('routing preserves MIDI channels and the guest slot but never accepts executable paths', () => {
  const tracks = pattern.tracks;
  const [line,json] = hostSnapshot(pattern,null,true,'','',[1,16,17,'path.vst3']).slice(6).split('\n');
  const data = JSON.parse(json);
  assert.deepEqual(data.routes,[1,16,17,0]);
  assert.ok(!json.includes('path.vst3'));
  const events = line.split(' ').map(Number).slice(4);
  let i=0;
  for (const [part,t] of tracks.entries()) for (const note of t.notes) {
    assert.equal(Math.floor(events[i+3]/4),data.routes[part]);
    i+=6;
  }
  assert.equal(events.length,i);
  assert.deepEqual(trackRoutes(pattern,[18,-1,1.2,'2']),[0,0,0,0]);
  assert.equal(trackRoutes(pattern,[17,17,17,17],true)[tracks.findIndex(t=>t.role==='drums')],0);
});
