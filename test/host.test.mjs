import test from 'node:test';
import assert from 'node:assert/strict';
import { dragMessage, hostSnapshot } from '../public/host.mjs';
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
