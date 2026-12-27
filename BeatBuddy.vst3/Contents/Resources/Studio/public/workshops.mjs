const roots = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function ideaKey(label) {
  const match = label.trim().replace('♭', 'b').replace('♯', '#')
    .match(/^([a-g])([#b]?)\s*(major|maj|minor|min|m|dorian|phrygian|pentatonic)?(?:\s|$)/i);
  if (!match) return {};
  const index = roots.indexOf(match[1].toUpperCase()) + (match[2] === '#' ? 1 : match[2] ? -1 : 0);
  const mode = match[3]?.toLowerCase();
  return { key: roots[(index + 12) % 12], scale: mode === 'm' || mode === 'min' ? 'minor' : mode === 'maj' ? 'major' : mode };
}

export function shapeIdea(idea, energy, vocal) {
  const low = energy === 'Low and spacious';
  const shift = low ? -12 : energy === 'High energy' ? 12 : 0;
  const rhythm = low ? 'Leave long gaps between phrases.' : shift ? 'Build momentum with short fills every two bars.' : '';
  const voice = { Rap: 'Leave room for a rap verse.', Sung: 'Let the melody breathe between sung lines.', Instrumental: 'Use an instrumental lead.' }[vocal];
  return { ...idea, bpm: Math.min(240, Math.max(40, Number(idea.bpm) + shift)),
    groove: [idea.groove, rhythm, voice].filter(Boolean).join(' '),
    lyricSeed: vocal === 'Instrumental' ? '' : idea.lyricSeed,
    soundPalette: idea.soundPalette.map(sound => vocal === 'Instrumental' && sound === 'vocal chop' ? 'muted guitar' : sound) };
}

const challenges = {
  'BPM and groove': ['Keep the tempo constant and delay only alternate hats. Compare against straight hats.', 'Build two grooves at the same BPM using only timing and velocity. Blind-test which feels faster.'],
  'Building a beat': ['Write a two-bar response to your first drum pattern using ghost notes.', 'Make a four-bar groove with a repeating three-step accent. Resolve the accent on the next downbeat.'],
  'Scales and keys': ['Keep a single bass note and compare the major and minor third above it.', 'Keep the tonic fixed. Compare natural minor with Dorian by raising the sixth. Explain how the color changes.'],
  'Chords and progressions': ['Invert two chords so the top note moves by the smallest possible interval.', 'Keep a common tone across four chords, then write a bass line moving against the top voice.'],
  'Bass lines': ['Compare a bass note on each kick with one that answers the kick.', 'Make two versions with identical pitches. Change note lengths to control low-end overlap and compare in mono.'],
  'Song arrangement': ['Create a breakdown using only mutes, then bring back the hook in stages.', 'Build two transitions into the same hook. Use silence in one and harmonic tension in the other. Compare at matched levels.'],
  'Mixing basics': ['Make a volume-only balance, then compare it with one using EQ at the same loudness.', 'Compare two mixes in mono at matched loudness. Identify masking and solve it with a single automation move.']
};

export function practice(topic, level, beginner) {
  if (level === 'Beginner') return beginner;
  return challenges[topic][level === 'Advanced' ? 1 : 0];
}

export function lyricText(draft, structure) {
  const sections = structure === 'Hook ideas only' ? ['hook']
    : structure === 'Verse + hook' ? ['verse1', 'hook']
    : structure === 'Hook + 2 verses' ? ['hook', 'verse1', 'verse2'] : ['verse1', 'hook', 'verse2', 'bridge'];
  const labels = { hook: 'HOOK', verse1: 'VERSE 1', verse2: 'VERSE 2', bridge: 'BRIDGE' };
  const lines = sections.filter(id => draft[id]?.some(line => line.trim()))
    .map(id => labels[id] + '\n' + draft[id].join('\n'));
  if (!lines.length) throw new Error('No lyrics came back for that structure. Try a different model or structure.');
  return [draft.title, ...lines].join('\n\n');
}
