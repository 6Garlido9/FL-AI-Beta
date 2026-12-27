export const songLengths = [16, 32, 64];

const layouts = {
  classic: [['Intro', 2], ['Verse', 4], ['Chorus', 4], ['Break', 2], ['Chorus', 2], ['Outro', 2]],
  hook: [['Chorus', 4], ['Verse', 4], ['Break', 2], ['Chorus', 4], ['Outro', 2]],
  dance: [['Intro', 2], ['Build', 2], ['Drop', 4], ['Break', 2], ['Build', 2], ['Drop', 3], ['Outro', 1]]
};

export function sectionsFor(form, bars) {
  if (!Object.hasOwn(layouts, form) || !songLengths.includes(bars)) throw new Error('Choose a valid song form and length.');
  let start = 0;
  return layouts[form].map(([name, units]) => {
    const section = { name, start, bars: units * bars / 16 };
    start += section.bars;
    return section;
  });
}

// Keep the original rhythm and pitch. Create contrast by changing the active
// parts, dynamics and drum density as each section develops.
function intensity(role, section, progress, note, foundation) {
  const drums = role === 'drums';
  const lead = role === 'melody' || role === 'arp';
  const hat = drums && [42, 44, 46].includes(note.pitch);
  switch (section.name) {
    case 'Intro':
      if (foundation) return .56 + .4 * progress;
      if (drums && hat && progress >= .5) return .65;
      return 0;
    case 'Verse':
      if (lead && !foundation && progress < .5) return 0;
      return lead ? .74 : .88;
    case 'Break':
      if (foundation) return .66;
      return lead ? .62 : 0;
    case 'Build':
      if (role === 'bass' && !foundation && progress > .72) return 0;
      return .65 + progress * .45;
    case 'Outro':
      if (!foundation && (lead || progress >= .5)) return 0;
      return .85 - .7 * progress;
    case 'Drop':
      return drums || role === 'bass' ? 1.12 : 1;
    default:
      return 1.04;
  }
}

export function arrangeSong(pattern, form, bars, synced = false) {
  const sections = sectionsFor(form, bars);
  if (pattern.bars > 8) throw new Error('Start with a pattern of up to eight bars.');
  const foundation = ['chords', 'pad', 'melody', 'arp', 'bass', 'drums'].find(role =>
    pattern.tracks.some(t => t.role === role && t.notes.length));
  if (!foundation) throw new Error('Add notes before arranging a song.');
  // Short sections may use only part of an eight-bar phrase. Alternate the
  // source window, keeping every part and the chord labels on the same bars.
  const phrase = pattern.bars * 4;
  const anchor = pattern.tracks.find(t => t.role === foundation && t.notes.length);
  const offsets = new Map();
  for (const section of sections) {
    const length = section.bars * 4;
    const endPhrase = ['Chorus', 'Drop', 'Outro'].includes(section.name);
    let offset = endPhrase ? Math.max(0, phrase - length) : 0;
    if (!anchor.notes.some(note => note.startBeat >= offset && note.startBeat < offset + length)) {
      offset = Math.min(phrase - length, Math.floor(anchor.notes[0].startBeat / 4) * 4);
    }
    offsets.set(section, synced ? (section.start * 4) % phrase : offset);
  }
  const tracks = pattern.tracks.map(part => {
    const notes = [];
    for (const section of sections) {
      const start = section.start * 4;
      const length = section.bars * 4;
      for (let offset = -offsets.get(section); offset < length; offset += phrase) {
        for (const note of part.notes) {
          const local = offset + note.startBeat;
          if (local < 0 || local >= length) continue;
          const amount = synced && part.role === 'drums' && section.name === 'Intro' ? .7
            : intensity(part.role, section, local / length, note, part.role === foundation);
          if (!amount) continue;
          notes.push({ ...note, startBeat: start + local,
            durationBeats: Math.min(note.durationBeats, length - local),
            velocity: Math.max(1, Math.min(127, Math.round(note.velocity * amount))) });
        }
      }
      if (!synced && part.role === 'drums' && part.notes.length && ['Build', 'Verse', 'Break'].includes(section.name)) {
        const count = section.name === 'Build' ? 8 : 3;
        for (let i = 0; i < count; i++) {
          const startBeat = start + length - (count - i) / count;
          if (!notes.some(n => n.pitch === 38 && Math.abs(n.startBeat - startBeat) < .07)) {
            notes.push({ pitch: 38, velocity: Math.round(45 + i * 58 / count), startBeat, durationBeats: .1 });
          }
        }
      }
    }
    if (notes.length > 8192) throw new Error('This pattern is too dense. Choose a shorter arrangement.');
    return { ...part, ...(part.mix && { mix: { ...part.mix } }), notes: notes.sort((a,b) => a.startBeat - b.startBeat) };
  });
  const chords = pattern.chordProgression || [];
  const chordProgression = chords.length ? sections.flatMap(s =>
    Array.from({ length: s.bars }, (_, i) => chords[((i + offsets.get(s) / 4) % pattern.bars) % chords.length])) : [];
  return { ...pattern, bars, form, sections, chordProgression, tracks,
    title: pattern.title.slice(0, 68) + ' · ' + bars + ' bars',
    summary: 'Select a section to edit and preview it. WAV and MIDI always export the full song.' };
}

// Clip sustained notes at the edges without changing the editable originals.
export function sectionTrack(track, section) {
  if (!section) return track;
  const from = section.start * 4, to = from + section.bars * 4;
  return { ...track, notes: track.notes.flatMap(note => {
    const start = Math.max(from, note.startBeat);
    const end = Math.min(to, note.startBeat + note.durationBeats);
    return start < end ? [{ ...note, startBeat: start - from, durationBeats: end - start }] : [];
  }) };
}
