const keySemitones = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const scaleIntervals = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  pentatonic: [0, 3, 5, 7, 10]
};
const roleNames = { melody: 'Melody', chords: 'Chords', bass: 'Bass', drums: 'Drums', arp: 'Arpeggio', pad: 'Pad' };
const supportedRoles = new Set(Object.keys(roleNames));

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function makeOfflineSketch(request) {
  const bars = Math.min(8, Math.max(1, Math.round(Number(request.bars) || 4)));
  const bpm = Math.min(240, Math.max(40, Math.round(Number(request.bpm) || 120)));
  const key = keySemitones[request.key] === undefined ? 'C' : request.key;
  const scale = scaleIntervals[request.scale] ? request.scale : 'minor';
  const intervals = scaleIntervals[scale];
  const root = keySemitones[key];
  const degree = index => {
    const octave = Math.floor(index / intervals.length);
    const inScale = ((index % intervals.length) + intervals.length) % intervals.length;
    return octave * 12 + intervals[inScale];
  };

  let seed = Date.now() >>> 0;
  for (const character of String(request.prompt ?? '')) seed = ((seed ^ character.charCodeAt(0)) * 16777619) >>> 0;
  const random = seededRandom(seed);
  const chordDegrees = scale === 'major' ? [0, 4, 5, 3] : [0, 5, 2, 6];
  const chordNames = scale === 'major' ? ['I', 'V', 'vi', 'IV'] : ['i', 'VI', 'III', 'VII'];
  const chordProgression = Array.from({ length: bars }, (_, bar) => chordNames[bar % chordNames.length]);
  const trackTypes = Array.isArray(request.trackTypes) ? request.trackTypes.filter(role => supportedRoles.has(role)) : [];
  const tracks = [];
  const totalBeats = bars * 4;
  const swing = Math.min(75, Math.max(0, Number(request.swing) || 0)) / 100;

  if (trackTypes.includes('chords')) {
    const notes = [];
    for (let bar = 0; bar < bars; bar += 1) {
      const chordRoot = chordDegrees[bar % chordDegrees.length];
      for (const chordTone of [0, 2, 4]) {
        notes.push({
          pitch: 48 + root + degree(chordRoot + chordTone),
          startBeat: bar * 4,
          durationBeats: 3.7,
          velocity: chordTone === 0 ? 74 : 62
        });
      }
    }
    tracks.push({ role: 'chords', name: 'Soft chords', notes });
  }

  if (trackTypes.includes('bass')) {
    const notes = [];
    for (let bar = 0; bar < bars; bar += 1) {
      const chordRoot = chordDegrees[bar % chordDegrees.length];
      notes.push({ pitch: 24 + root + degree(chordRoot), startBeat: bar * 4, durationBeats: 1.4, velocity: 95 });
      notes.push({ pitch: 24 + root + degree(chordRoot), startBeat: bar * 4 + 2, durationBeats: 0.8, velocity: 78 });
      if (random() > .45) notes.push({ pitch: 24 + root + degree(chordRoot + 4), startBeat: bar * 4 + 3.5 + swing * .2, durationBeats: .35, velocity: 70 });
    }
    tracks.push({ role: 'bass', name: 'Low end', notes });
  }

  if (trackTypes.includes('drums')) {
    const notes = [];
    for (let bar = 0; bar < bars; bar += 1) {
      notes.push({ pitch: 36, startBeat: bar * 4, durationBeats: .18, velocity: 105 });
      notes.push({ pitch: 38, startBeat: bar * 4 + 1, durationBeats: .18, velocity: 86 });
      notes.push({ pitch: 36, startBeat: bar * 4 + 2, durationBeats: .18, velocity: 92 });
      notes.push({ pitch: 38, startBeat: bar * 4 + 3, durationBeats: .18, velocity: 82 });
      for (let eighth = 0; eighth < 8; eighth += 1) {
        const hit = eighth * .5 + (eighth % 2 === 1 ? swing * .22 : 0);
        if (random() > .12) {
          const pitch = eighth % 4 === 3 && random() > .7 ? 46 : 42;
          notes.push({ pitch, startBeat: bar * 4 + hit, durationBeats: .12, velocity: 42 + Math.round(random() * 28) });
        }
      }
    }
    tracks.push({ role: 'drums', name: 'Pocket drums', notes });
  }

  if (trackTypes.includes('melody')) {
    const notes = [];
    let melodicDegree = intervals.length + 1;
    for (let bar = 0; bar < bars; bar += 1) {
      const count = 3 + Math.floor(random() * 3);
      const candidates = Array.from({ length: 8 }, (_, index) => index * .5);
      for (let index = 0; index < count; index += 1) {
        const slotIndex = Math.floor(random() * candidates.length);
        const beat = candidates.splice(slotIndex, 1)[0];
        const direction = random() > .52 ? 1 : -1;
        melodicDegree = Math.min(intervals.length * 3 - 1,
          Math.max(intervals.length, melodicDegree + direction * (random() > .72 ? 2 : 1)));
        const startBeat = Math.min(totalBeats - .05,
          bar * 4 + beat + (beat % 1 === .5 ? swing * .22 : 0));
        const desiredLength = [.25, .5, .5, .75][Math.floor(random() * 4)];
        notes.push({
          pitch: 48 + root + degree(melodicDegree),
          startBeat,
          durationBeats: Math.min(desiredLength, totalBeats - startBeat),
          velocity: 66 + Math.floor(random() * 32)
        });
      }
    }
    tracks.push({ role: 'melody', name: 'Lead idea', notes });
  }

  return {
    title: `Quick sketch in ${key} ${scale}`,
    summary: 'A rule-based sketch made on your computer from your key, scale, tempo, swing, and track choices. Use it as a starting point, or add an API key for a custom AI arrangement.',
    chordProgression,
    bars, bpm, key, scale, swing: Math.round(swing * 100), tracks
  };
}

function encodeVariableLength(value) {
  let remaining = Math.max(0, Math.floor(value));
  const bytes = [remaining & 0x7f];
  remaining >>>= 7;
  while (remaining > 0) {
    bytes.unshift((remaining & 0x7f) | 0x80);
    remaining >>>= 7;
  }
  return bytes;
}

function encodeText(text) {
  return [...new TextEncoder().encode(text)];
}

function midiChunk(name, data) {
  const size = data.length;
  return [
    ...encodeText(name),
    (size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255,
    ...data
  ];
}

function createMetaTrack(project) {
  const tempo = Math.round(60_000_000 / project.bpm);
  return [
    0, 0xff, 0x03, 5, ...encodeText('Tempo'),
    0, 0xff, 0x51, 3, (tempo >>> 16) & 255, (tempo >>> 8) & 255, tempo & 255,
    0, 0xff, 0x58, 4, 4, 2, 24, 8,
    ...encodeVariableLength(project.bars * 4 * 960), 0xff, 0x2f, 0
  ];
}

function createNoteTrack(track, channel, totalBeats) {
  const events = [];
  for (const note of track.notes) {
    const start = Math.max(0, Math.round(note.startBeat * 960));
    const end = Math.min(Math.round(totalBeats * 960), Math.max(start + 1,
      Math.round((note.startBeat + note.durationBeats) * 960)));
    events.push({ tick: start, order: 1, bytes: [0x90 | channel, note.pitch, note.velocity] });
    events.push({ tick: end, order: 0, bytes: [0x80 | channel, note.pitch, 0] });
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const nameBytes = encodeText(track.name);
  const data = [0, 0xff, 0x03, ...encodeVariableLength(nameBytes.length), ...nameBytes];
  let cursor = 0;
  for (const event of events) {
    data.push(...encodeVariableLength(event.tick - cursor), ...event.bytes);
    cursor = event.tick;
  }
  data.push(...encodeVariableLength(Math.max(0, totalBeats * 960 - cursor)), 0xff, 0x2f, 0);
  return data;
}

export function buildMidi(project) {
  const tempoTrack = createMetaTrack(project);
  let melodicChannel = 0;
  const noteTracks = project.tracks.map(track => {
    const channel = track.role === 'drums' ? 9 : melodicChannel++ % 9;
    return createNoteTrack(track, channel, project.bars * 4);
  });
  const allTracks = [tempoTrack, ...noteTracks].map(track => midiChunk('MTrk', track));
  const header = midiChunk('MThd', [0, 1, 0, allTracks.length, 3, 0xc0]);
  return new Uint8Array([...header, ...allTracks.flat()]);
}

export function sanitiseProject(value) {
  const arrangement = value?.arrangement ?? value;
  if (!arrangement || !Array.isArray(arrangement.tracks)) {
    throw new Error('This file does not contain a Beat Buddy arrangement.');
  }
  const bars = Math.min(8, Math.max(1, Math.round(Number(arrangement.bars) || 4)));
  const bpm = Math.min(240, Math.max(40, Math.round(Number(arrangement.bpm) || 120)));
  const tracks = arrangement.tracks.filter(track => supportedRoles.has(track.role)).slice(0, 6).map(track => ({
    role: track.role,
    name: String(track.name || roleNames[track.role]).slice(0, 50),
    notes: (Array.isArray(track.notes) ? track.notes : []).slice(0, 96).flatMap(note => {
      const pitch = Number(note.pitch);
      const startBeat = Number(note.startBeat);
      const durationBeats = Number(note.durationBeats);
      const velocity = Number(note.velocity);
      if (![pitch, startBeat, durationBeats, velocity].every(Number.isFinite)) return [];
      const start = Math.min(Math.max(0, startBeat), bars * 4 - .05);
      return [{
        pitch: Math.round(Math.min(127, Math.max(0, pitch))),
        startBeat: start,
        durationBeats: Math.min(8, bars * 4 - start, Math.max(.05, durationBeats)),
        velocity: Math.round(Math.min(127, Math.max(1, velocity)))
      }];
    })
  }));
  if (!tracks.length) throw new Error('The project has no supported tracks.');
  return {
    title: String(arrangement.title || 'Imported idea').slice(0, 80),
    summary: String(arrangement.summary || '').slice(0, 600),
    chordProgression: Array.isArray(arrangement.chordProgression)
      ? arrangement.chordProgression.slice(0, bars).map(String)
      : [],
    bars, bpm,
    key: keySemitones[arrangement.key] === undefined ? 'C' : arrangement.key,
    scale: scaleIntervals[arrangement.scale] ? arrangement.scale : 'minor',
    swing: Math.min(75, Math.max(0, Number(arrangement.swing) || 0)),
    tracks
  };
}
