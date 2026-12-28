import { cleanSound } from './tones.mjs';
import { sectionsFor, songLengths } from './song.mjs';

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

// Positions are sixteenths within one bar. Alternate kicks answer the first bar.
export const styles = {
  trap: { name: 'Trap', match: /\btrap\b/, kick: [[0, 6, 11], [0, 3, 10, 14]], back: [8], hats: 2, roots: [0, 5, 2, 6], hook: [0, 3, 6, 10, 12] },
  drill: { name: 'UK drill', match: /\bdrill\b/, kick: [[0, 7, 10], [0, 5, 11, 14]], back: [8], hats: 3, roots: [0, 0, 5, 4], hook: [0, 6, 9, 14] },
  lofi: { name: 'Lo-fi', match: /lo[- ]?fi|dusty|chill|jazzy/, kick: [[0, 7, 10], [0, 6, 9]], back: [4, 12], hats: 2, roots: [0, 3, 1, 4], hook: [2, 5, 10, 14] },
  house: { name: 'House', match: /house|disco/, kick: [[0, 4, 8, 12], [0, 4, 8, 12]], back: [4, 12], hats: 2, roots: [0, 5, 3, 4], hook: [2, 6, 7, 10, 14] },
  techno: { name: 'Techno', match: /techno/, kick: [[0, 4, 8, 12], [0, 4, 8, 12]], back: [4, 12], hats: 1, roots: [0, 0, 0, 1], hook: [0, 3, 6, 9, 12, 15] },
  phonk: { name: 'Phonk', match: /phonk|cowbell/, kick: [[0, 4, 8, 12], [0, 4, 8, 11, 12]], back: [4, 12], hats: 2, roots: [0, 0, 6, 5], hook: [0, 2, 5, 8, 11, 14] },
  jungle: { name: 'Jungle', match: /jungle|breakcore/, kick: [[0, 6, 10], [0, 3, 10, 13]], back: [4, 12], hats: 1, roots: [0, 5, 3, 6], hook: [0, 3, 7, 11] },
  dnb: { name: 'Drum & bass', match: /drum.?(?:and|&|n).?bass|\bdnb\b/, kick: [[0, 10], [0, 7, 10]], back: [4, 12], hats: 2, roots: [0, 2, 5, 3], hook: [0, 7, 10, 14] },
  boom: { name: 'Boom bap', match: /boom.?bap|hip.?hop|rap/, kick: [[0, 6, 10], [0, 3, 7, 10]], back: [4, 12], hats: 2, roots: [0, 5, 2, 6], hook: [0, 3, 7, 10] }
};

export function makeOfflineSketch(request, previous, locks = []) {
  const bars = Math.min(8, Math.max(1, Math.round(Number(request.bars) || 4)));
  const bpm = Math.min(240, Math.max(40, Math.round(Number(request.bpm) || 120)));
  const key = Object.hasOwn(keySemitones, request.key) ? request.key : 'C';
  const scale = Object.hasOwn(scaleIntervals, request.scale) ? request.scale : 'minor';
  const swing = Math.round(Math.min(75, Math.max(0, Number(request.swing) || 0)));
  const genre = Object.hasOwn(styles, request.genre) ? request.genre :
    Object.keys(styles).find(id => styles[id].match.test(String(request.prompt || '').toLowerCase())) || 'boom';
  const style = styles[genre];
  const seed = String(request.seed ?? '').trim().slice(0, 32) || String(Math.floor(Math.random() * 1e9));
  let hash = 2166136261;
  for (const char of seed) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  const random = seededRandom(hash);
  const intervals = scaleIntervals[scale];
  const degree = i => 12 * Math.floor(i / intervals.length) + intervals[(i % intervals.length + intervals.length) % intervals.length];
  const root = keySemitones[key];
  const roles = ['chords', 'bass', 'drums', 'melody'].filter(role => request.trackTypes?.includes(role));
  if (locks.length && (!previous || previous.bars !== bars || previous.key !== key || previous.scale !== scale ||
      previous.genre !== genre || locks.some(role => !roles.includes(role)))) {
    throw new Error('Unlock tracks before changing style, key, scale, length or removing a locked track.');
  }
  const tracks = [];
  const roots = Array.from({ length: bars }, (_, bar) => style.roots[bar % 4] % intervals.length);
  const chordProgression = roots.map(i => {
    const name = Object.keys(keySemitones)[(root + degree(i)) % 12];
    const third = degree(i + 2) - degree(i);
    const fifth = degree(i + 4) - degree(i);
    if (intervals.length === 5) return name + ' (pent.)';
    return name + (fifth === 6 ? 'dim' : third === 3 ? 'm' : '') +
      (genre === 'lofi' ? (degree(i + 6) - degree(i) === 11 ? 'maj7' : '7') : '');
  });
  const hook = style.hook.map(() => [0, 2, 4, 2, 1][Math.floor(random() * 5)]);
  const dance = ['house', 'techno'].includes(genre);
  const loose = ['lofi', 'boom'].includes(genre);
  const kicksByBar = roots.map((_, bar) => {
    const steps = [...style.kick[bar % 2]];
    if (!dance && genre !== 'phonk' && random() < .55) {
      const pickup = random() < .5 ? 13 : 15;
      if (!steps.includes(pickup)) steps.push(pickup);
    }
    return steps.sort((a, b) => a - b);
  });
  const names = { drums: style.name + ' kit', bass: dance ? 'Pulse bass' : 'Sub bass',
    chords: dance ? 'Key stabs' : 'Warm keys', melody: genre === 'phonk' ? 'Cowbell' : 'Bell lead' };
  for (const role of roles) {
    const held = locks.includes(role) && previous.tracks.find(track => track.role === role);
    if (held) { tracks.push(held); continue; }
    // A separate stream per part keeps a solo regeneration in sync with a full sketch.
    const dice = seededRandom(hash ^ role.charCodeAt(0) * 65537);
    const notes = [];
    for (let bar = 0; bar < bars; bar++) {
      const chord = roots[bar];
      const fill = bar % 4 === 3;
      const kicks = kicksByBar[bar];
      function hit(step, pitch, length, velocity) {
        const shuffle = (2 - Math.abs(step % 4 - 2)) * swing / 1000;
        const lag = loose && step && role !== 'bass' ? dice() * .028 : 0;
        const startBeat = Math.min(bars * 4 - .05, bar * 4 + step / 4 + shuffle + lag);
        notes.push({ pitch, startBeat, durationBeats: Math.min(length, bars * 4 - startBeat),
          velocity: Math.round(velocity + dice() * 10 - 5) });
      }
      if (role === 'drums') {
        for (const step of kicks) hit(step, 36, .2, step ? 105 : 116);
        for (const step of style.back) hit(step, dance || genre === 'trap' ? 39 : 38, .2, 105);
        for (let step = 0; step < 16; step += style.hats) {
          const open = dance ? step % 4 === 2 : step === 14 && bar % 2;
          if (!dance && step % 4 === 2 && dice() < .16) continue;
          hit(step, open ? 46 : 42, open ? .32 : .09, open ? 78 : step % 4 ? 50 : 72);
        }
        if (genre === 'trap' || genre === 'drill') {
          const roll = genre === 'trap' ? 6 : 12;
          for (const offset of [.5, 1, 1.5]) hit(roll + offset, 42, .07, 42 + offset * 14);
        }
        if (genre === 'dnb' || loose) hit(bar % 2 ? 9 : 7, 38, .1, 35);
        if (fill) for (const step of [13, 14, 15]) hit(step, 38, .1, 48 + (step - 13) * 18);
      } else if (role === 'bass') {
        const steps = dance ? [2, 6, 10, 14] : kicks;
        steps.forEach((step, i) => {
          const tone = chord + (i && dice() < .28 ? 4 : 0);
          const pitch = 24 + root + degree(tone);
          hit(step, 29 + (pitch - 29 + 12) % 12, ((steps[i + 1] ?? 16) - step) * .16, 96);
        });
      } else if (role === 'chords') {
        const inversion = dice() < .5;
        for (const step of dance ? [2, 7, 10] : [0]) {
          for (const tone of genre === 'lofi' ? [0, 2, 4, 6] : [0, 2, 4]) {
            const pitch = 48 + root + degree(chord + tone);
            const voiced = pitch > 71 ? pitch - 12 : inversion && pitch < 60 && tone === 0 ? pitch + 12 : pitch;
            hit(step, voiced, dance ? .38 : 3.65, 66);
          }
        }
      } else {
        style.hook.forEach((step, i) => {
          const answer = bar % 2 && i === hook.length - 1;
          const tone = answer ? (fill ? 0 : 2) : hook[i];
          const pitch = 60 + root + degree(chord + tone);
          hit(step, pitch > 83 ? pitch - 12 : pitch, Math.min(.72, ((style.hook[i + 1] ?? 16) - step) * .2), 80);
        });
      }
    }
    const mix = previous?.tracks.find(part => part.role === role)?.mix;
    tracks.push({ role, name: names[role], ...(mix ? { mix: trackMix(mix) } : {}),
      notes: notes.sort((a, b) => a.startBeat - b.startBeat) });
  }
  return {
    title: style.name + ' in ' + key + ' ' + scale,
    summary: 'Click a track to edit it. Lock a part you like before trying another pattern.',
    bars, bpm, key, scale, swing, genre, seed, chordProgression, tracks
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
  const markers = [];
  let cursor = 0;
  for (const section of project.sections || []) {
    const tick = section.start * 4 * 960;
    const label = encodeText(section.name);
    markers.push(...encodeVariableLength(tick - cursor), 0xff, 0x06, ...encodeVariableLength(label.length), ...label);
    cursor = tick;
  }
  return [
    0, 0xff, 0x03, 5, ...encodeText('Tempo'),
    0, 0xff, 0x51, 3, (tempo >>> 16) & 255, (tempo >>> 8) & 255, tempo & 255,
    0, 0xff, 0x58, 4, 4, 2, 24, 8,
    ...markers, ...encodeVariableLength(project.bars * 4 * 960 - cursor), 0xff, 0x2f, 0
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

export const maxTrackNotes = 512;

export function trackMix(value) {
  const limit = (v, min, max, fallback) => Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  return { volume: limit(value?.volume, 0, 150, 100), pan: limit(value?.pan, -100, 100, 0),
    mute: value?.mute === true, solo: value?.solo === true };
}

export function sanitiseProject(value) {
  const arrangement = value?.arrangement ?? value;
  if (!arrangement || !Array.isArray(arrangement.tracks)) {
    throw new Error('This file does not contain a Beat Buddy arrangement.');
  }
  const song = songLengths.includes(arrangement.bars) && typeof arrangement.form === 'string';
  const bars = song ? arrangement.bars : Math.min(8, Math.max(1, Math.round(Number(arrangement.bars) || 4)));
  const bpm = Math.min(240, Math.max(40, Math.round(Number(arrangement.bpm) || 120)));
  const tracks = arrangement.tracks.filter(track => supportedRoles.has(track.role)).slice(0, 6).map(track => ({
    role: track.role,
    ...(track.sound && { sound: cleanSound(track.sound,track.role) }),
    name: String(track.name || roleNames[track.role]).slice(0, 50),
    ...(track.mix ? { mix: trackMix(track.mix) } : {}),
    notes: (Array.isArray(track.notes) ? track.notes : []).slice(0, song ? 8192 : maxTrackNotes).flatMap(note => {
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
    ...(song ? { form: arrangement.form, sections: sectionsFor(arrangement.form, bars) } : {}),
    title: String(arrangement.title || 'Imported idea').slice(0, 80),
    summary: String(arrangement.summary || '').slice(0, 600),
    chordProgression: Array.isArray(arrangement.chordProgression)
      ? arrangement.chordProgression.slice(0, bars).map(String)
      : [],
    ...(Object.hasOwn(styles, arrangement.genre) ? { genre: arrangement.genre, seed: String(arrangement.seed ?? '').slice(0, 32) } : {}),
    bars, bpm,
    key: keySemitones[arrangement.key] === undefined ? 'C' : arrangement.key,
    scale: scaleIntervals[arrangement.scale] ? arrangement.scale : 'minor',
    swing: Math.min(75, Math.max(0, Number(arrangement.swing) || 0)),
    tracks
  };
}
