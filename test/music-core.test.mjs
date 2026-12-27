import test from 'node:test';
import assert from 'node:assert/strict';
import { makeOfflineSketch, sanitiseProject, buildMidi } from '../public/music-core.mjs';

const roles = ['bass', 'chords', 'drums', 'melody'];

test('offline sketches stay in key and within the loop at maximum swing', t => {
  t.mock.method(Date, 'now', () => 123456);
  for (const bars of [1, 2, 4, 8]) {
    const project = makeOfflineSketch({
      key: 'B', scale: 'minor', bpm: 142, bars, swing: 75, trackTypes: roles
    });
    assert.equal(project.bpm, 142);
    assert.equal(project.chordProgression.length, bars);
    assert.deepEqual(project.tracks.map(track => track.role).sort(), roles);
    for (const { role, notes } of project.tracks) {
      assert.ok(notes.length > 0);
      for (const note of notes) {
        assert.ok(note.startBeat >= 0 && note.durationBeats > 0);
        assert.ok(note.startBeat + note.durationBeats <= bars * 4 + 1e-9);
        assert.ok(Number.isInteger(note.pitch) && note.pitch >= 0 && note.pitch <= 127);
        assert.ok(note.velocity >= 1 && note.velocity <= 127);
        if (role !== 'drums') assert.ok([11, 1, 2, 4, 6, 7, 9].includes(note.pitch % 12));
      }
    }
  }
});

test('offline settings respect limits and track selection', () => {
  const project = makeOfflineSketch({
    bars: 20, bpm: 10, swing: 100, trackTypes: ['bass', 'unknown', 'bass']
  });
  assert.deepEqual([project.bars, project.bpm, project.swing], [8, 40, 75]);
  assert.deepEqual(project.tracks.map(track => track.role), ['bass']);
});

test('project import rejects missing arrangements and unsupported tracks', () => {
  assert.throws(() => sanitiseProject(null), /arrangement/);
  assert.throws(() => sanitiseProject({ tracks: [{ role: 'unknown' }] }), /supported tracks/);
});

test('import drops malformed notes and clips notes at the loop boundary', () => {
  const arrangement = { bars: 1, bpm: 300, tracks: [{ role: 'pad', notes: [
    { pitch: 150, startBeat: 3.5, durationBeats: 2, velocity: -5 }, {}
  ] }] };
  const project = sanitiseProject({ arrangement });
  assert.deepEqual(project, sanitiseProject(arrangement));
  assert.equal(project.bpm, 240);
  assert.deepEqual(project.tracks[0].notes, [
    { pitch: 127, startBeat: 3.5, durationBeats: 0.5, velocity: 1 }
  ]);
});

test('MIDI has a tempo track, channel 10 drums and exact loop length', () => {
  const note = { pitch: 36, velocity: 100, startBeat: 0, durationBeats: 1 };
  const file = Buffer.from(buildMidi({ bpm: 120, bars: 1, tracks: [
    { role: 'drums', name: 'D', notes: [note] },
    { role: 'bass', name: 'B', notes: [note, { ...note, startBeat: 1 }] }
  ] }));
  // Format 1, three tracks, 960 ticks per quarter note.
  assert.equal(file.subarray(0, 14).toString('hex'), '4d546864000000060001000303c0');
  let offset = 14;
  function readTrack() {
    assert.equal(file.toString('ascii', offset, offset + 4), 'MTrk');
    const length = file.readUInt32BE(offset + 4);
    offset += 8;
    const track = file.subarray(offset, offset + length);
    offset += length;
    return track;
  }
  const tempo = readTrack();
  assert.ok(tempo.includes(Buffer.from([0xff, 0x51, 3, 0x07, 0xa1, 0x20]))); // 500000 µs
  assert.deepEqual([...tempo.subarray(-5)], [0x9e, 0, 0xff, 0x2f, 0]); // 3840 ticks
  assert.deepEqual([...readTrack().subarray(5)], [
    0, 0x99, 36, 100, 0x87, 0x40, 0x89, 36, 0, 0x96, 0x40, 0xff, 0x2f, 0
  ]);
  // At the same tick, release the old note before retriggering it.
  assert.deepEqual([...readTrack().subarray(5)], [
    0, 0x90, 36, 100, 0x87, 0x40, 0x80, 36, 0,
    0, 0x90, 36, 100, 0x87, 0x40, 0x80, 36, 0, 0x8f, 0, 0xff, 0x2f, 0
  ]);
  assert.equal(offset, file.length);
});
