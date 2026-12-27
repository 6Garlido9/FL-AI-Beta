import test from 'node:test';
import assert from 'node:assert/strict';
import { editNotes, copyBar, mixerLevels } from '../public/editor.mjs';
import { buildMidi, makeOfflineSketch, sanitiseProject, trackMix } from '../public/music-core.mjs';

const note = { pitch: 60, startBeat: .25, durationBeats: .5, velocity: 94 };

test('rerolling keeps the mix on the correct track even when track order changes', () => {
  const project = makeOfflineSketch({ seed: 'a', trackTypes: ['bass'] });
  project.tracks[0].mix = trackMix({ pan: -35, volume: 74 });
  const next = makeOfflineSketch({ seed: 'b', trackTypes: ['chords', 'bass'] }, project);
  assert.equal(next.tracks[0].mix, undefined);
  assert.deepEqual(next.tracks[1].mix, project.tracks[0].mix);
});

test('draw, move, resize and remove a note without mutating undo snapshots', () => {
  const first = editNotes([], null, note, 2);
  const moved = editNotes(first, first[0], { ...note, pitch: 64, startBeat: 7.875, durationBeats: 2 }, 2);
  assert.deepEqual(first, [note]);
  assert.deepEqual(moved, [{ ...note, pitch: 64, startBeat: 7.875, durationBeats: .125 }]);
  assert.deepEqual(editNotes(moved, moved[0], null, 2), []);
});

test('same-step chords are allowed but duplicate note starts are blocked', () => {
  const chord = editNotes([note], null, { ...note, pitch: 67 }, 1);
  assert.equal(chord.length, 2);
  assert.throws(() => editNotes(chord, null, note, 1), /already starts/);
});

test('bar copy replaces only destination starts and respects the loop boundary', () => {
  const notes = [{ ...note, startBeat: 3.75 }, { ...note, startBeat: 5 }];
  const copied = copyBar(notes, 0, 2);
  assert.deepEqual(copied, [notes[0], { ...note, startBeat: 7.75, durationBeats: .25 }]);
  assert.equal(notes[1].startBeat, 5);
  assert.throws(() => copyBar(notes, 1, 2), /last/);
});

test('mute wins over solo and multiple solo tracks retain volume and stereo position', () => {
  assert.deepEqual(mixerLevels([{}, { mix: { solo: true, mute: true } },
    { mix: { solo: true, pan: -90, volume: 75 } }, { mix: { solo: true, pan: 100 } }]), [
    { gain: 0, pan: 0 }, { gain: 0, pan: 0 }, { gain: .75, pan: -.9 }, { gain: 1, pan: 1 }
  ]);
  assert.deepEqual(trackMix({ volume: 999, pan: -120, solo: 'yes' }),
    { volume: 150, pan: -100, mute: false, solo: false });
});

test('saved projects preserve mixer settings and dense edits while MIDI only reflects notes', () => {
  const notes = Array.from({ length: 300 }, (_, i) => ({
    ...note, pitch: 36 + i % 2, startBeat: Math.floor(i / 2) / 8, durationBeats: .1
  }));
  const project = sanitiseProject({ bars: 8, tracks: [{ role: 'drums', notes }] });
  const before = buildMidi(project);
  project.tracks[0].mix = trackMix({ mute: true, volume: 45, pan: 55 });
  const saved = sanitiseProject(JSON.parse(JSON.stringify({ arrangement: project })));
  assert.deepEqual(saved, project);
  assert.equal(saved.tracks[0].notes.length, 300);
  assert.deepEqual(buildMidi(saved), before);
  saved.tracks[0].notes.pop();
  assert.notDeepEqual(buildMidi(saved), before);
});
