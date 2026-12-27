import test from 'node:test';
import assert from 'node:assert/strict';
import { makeOfflineSketch, sanitiseProject, buildMidi } from '../public/music-core.mjs';
import { sectionsFor, arrangeSong, sectionTrack } from '../public/song.mjs';
import { encodeWav, renderWav } from '../public/wav.mjs';

const pattern = makeOfflineSketch({ seed: 'studio', bars: 8, genre: 'techno', bpm: 132, key: 'G',
  trackTypes: ['melody', 'bass', 'chords', 'drums'] });

test('all forms cover exactly the requested bars with editable, bounded notes', () => {
  for (const form of ['classic', 'hook', 'dance']) {
    for (const bars of [16, 32, 64]) {
      const song = arrangeSong(pattern, form, bars);
      let end = 0;
      for (const section of song.sections) {
        assert.equal(section.start, end);
        end += section.bars;
      }
      assert.equal(end, bars);
      assert.equal(song.chordProgression.length, bars);
      for (const part of song.tracks) {
        assert.ok(part.notes.length > 0);
        for (const note of part.notes) {
          assert.ok(note.startBeat >= 0 && note.durationBeats > 0 && note.startBeat + note.durationBeats <= bars * 4);
          assert.ok(note.velocity >= 1 && note.velocity <= 127);
        }
      }
    }
  }
  assert.throws(() => sectionsFor('bad', 16), /valid/);
});

test('quiet sections thin the arrangement and section preview keeps original positions intact', () => {
  const song = arrangeSong(pattern, 'classic', 32);
  const bass = song.tracks.find(track => track.role === 'bass');
  assert.equal(sectionTrack(bass, song.sections[0]).notes.length, 0);
  assert.ok(sectionTrack(bass, song.sections[2]).notes.length > 0);
  const sustain = { notes: [{ pitch: 65, startBeat: 3, durationBeats: 6 }] };
  assert.deepEqual(sectionTrack(sustain, { start: 1, bars: 1 }).notes, [{ pitch: 65, startBeat: 0, durationBeats: 4 }]);
  assert.equal(sustain.notes[0].startBeat, 3);
});

test('long song saves preserve dense drums, markers and MIDI timing', () => {
  const song = arrangeSong(pattern, 'dance', 64);
  assert.ok(song.tracks.find(track => track.role === 'drums').notes.length > 512);
  const loaded = sanitiseProject(JSON.parse(JSON.stringify({ arrangement: song })));
  const midi = Buffer.from(buildMidi(loaded));
  assert.deepEqual(midi, Buffer.from(buildMidi(song)));
  assert.equal(loaded.bars, 64);
  assert.deepEqual(loaded.sections, song.sections);
  for (const name of ['Intro', 'Build', 'Drop', 'Break', 'Outro']) assert.ok(midi.includes(Buffer.from(name)));
  const end = 22 + midi.readUInt32BE(18);
  // Four bars after the outro marker, 15360 ticks encoded as a MIDI variable-length delta.
  assert.deepEqual([...midi.subarray(end - 5, end)], [0xf8, 0, 0xff, 0x2f, 0]);
});

test('arranging a sparse pattern keeps material from late bars', () => {
  const sparse = { bars: 8, title: 'Late entry', tracks: [{ role: 'bass',
    notes: [{ startBeat: 30, durationBeats: 1, pitch: 36, velocity: 80 }] }] };
  assert.ok(arrangeSong(sparse, 'classic', 16).tracks[0].notes.length > 0);
});

test('WAV has a PCM stereo header, correct channel order and bounded signed samples', async () => {
  const wav = await encodeWav([1, 0, -2], [-1, .5, 2], 48000).arrayBuffer();
  const bytes = Buffer.from(wav);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  assert.equal(bytes.readUInt16LE(20), 1);
  assert.equal(bytes.readUInt16LE(22), 2);
  assert.equal(bytes.readUInt32LE(24), 48000);
  assert.equal(bytes.readUInt16LE(34), 16);
  assert.equal(bytes.readUInt32LE(40), 12);
  assert.deepEqual(Array.from({ length: 6 }, (_, i) => bytes.readInt16LE(44 + i * 2)),
    [32767, -32768, 0, 16384, -32768, 32767]);
});

test('WAV export handles chunk boundaries and rejects a silent mix', async () => {
  const left = new Float32Array(65537);
  const right = left.slice();
  assert.throws(() => encodeWav(left, right, 44100), /silent/);
  right[65536] = 1;
  const bytes = Buffer.from(await encodeWav(left, right, 44100).arrayBuffer());
  assert.equal(bytes.readInt16LE(bytes.length - 2), 32767);
  await assert.rejects(renderWav({ tracks: [{ mix: { mute: true }, notes: [{}] }] }, 44100), /audible/);
});
