import test from 'node:test';
import assert from 'node:assert/strict';
import { ideaKey, shapeIdea, practice, lyricText } from '../public/workshops.mjs';

test('idea handoff maps accidentals and preserves the scale', () => {
  assert.deepEqual(ideaKey('B♭ major'), { key: 'A#', scale: 'major' });
  assert.deepEqual(ideaKey('f#m'), { key: 'F#', scale: 'minor' });
  assert.deepEqual(ideaKey('Db Dorian'), { key: 'C#', scale: 'dorian' });
  assert.deepEqual(ideaKey('Choose freely'), {});
});

test('offline energy respects tempo bounds and instrumental removes vocal cues', () => {
  const idea = { bpm: 235, lyricSeed: 'seed', soundPalette: ['vocal chop'] };
  const high = shapeIdea(idea, 'High energy', 'Instrumental');
  assert.equal(high.bpm, 240);
  assert.equal(high.lyricSeed, '');
  assert.ok(!high.soundPalette.includes('vocal chop'));
  assert.equal(shapeIdea(idea, 'Low and spacious', 'Rap').bpm, 223);
});

test('each school topic offers distinct exercises for all three levels', () => {
  for (const topic of ['BPM and groove', 'Building a beat', 'Scales and keys', 'Chords and progressions', 'Bass lines', 'Song arrangement', 'Mixing basics']) {
    const tasks = ['Beginner', 'Intermediate', 'Advanced'].map(level => practice(topic, level, 'Basics'));
    assert.ok(tasks.every(Boolean));
    assert.equal(new Set(tasks).size, 3);
  }
});

test('lyrics respect section order and exclude writing advice from the editable draft', () => {
  const draft = { title: 'Title', hook: ['H'], verse1: ['A'], verse2: ['B'], bridge: ['C'], writerNotes: ['Advice'] };
  assert.equal(lyricText(draft, 'Verse + hook'), 'Title\n\nVERSE 1\nA\n\nHOOK\nH');
  assert.equal(lyricText(draft, 'Hook ideas only'), 'Title\n\nHOOK\nH');
  assert.throws(() => lyricText({ hook: [] }, 'Hook ideas only'), /No lyrics/);
});
