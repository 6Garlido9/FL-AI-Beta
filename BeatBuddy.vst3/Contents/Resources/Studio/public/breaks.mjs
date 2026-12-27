// A break is one continuous performance. Store it separately from pad samples.
const rate = 32000;
const counts = [1, 2, 4, 8];
const digit = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export function guessBars(seconds, filename, target) {
  const match = filename.match(/(?:^|[^0-9])([1248])[\s_-]*bars?(?=[^a-z]|$)/i);
  if (match) return +match[1];
  const bpm = +filename.match(/(?:^|[^0-9])(\d{2,3})[\s_-]*bpm/i)?.[1] || +filename.match(/(?:^|[^0-9])([1][0-9]{2})(?=[^0-9]|$)/)?.[1] || target || 165;
  const distance = n => Math.abs(Math.log2(n * 240 / seconds / bpm));
  return counts.reduce((best, n) => distance(n) < distance(best) ? n : best);
}

export function prepareBreak(buffer, bars) {
  if (!counts.includes(bars) || buffer.duration > 24 || buffer.duration < .5)
    throw new Error('Choose a trimmed drum loop between 0.5 and 24 seconds.');
  const length = Math.round(buffer.duration * rate);
  const pcm = new Float32Array(length);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  let peak = 0, text = bars + ':';
  for (let i = 0; i < length; i++) {
    const pos = i * buffer.sampleRate / rate;
    const j = Math.min(buffer.length - 1, Math.floor(pos));
    let value = 0;
    for (const channel of channels) value += channel[j] + ((channel[j+1] ?? channel[j]) - channel[j]) * (pos-j);
    const n = Math.round(Math.max(-1, Math.min(1, value / channels.length)) * 32767) || 0;
    pcm[i] = n / 32768;
    peak = Math.max(peak, Math.abs(n));
    text += digit[(n >> 8) & 255] + digit[n & 255];
  }
  if (peak < 4) throw new Error('This loop is silent. Choose another WAV.');
  return { pcm, bars, text };
}

export function restoreBreak(text) {
  if (!text) return null;
  if (typeof text !== 'string' || text.length < 2 + rate * 2 || text.length > 2 + rate * 24 * 4 ||
      (text.length-2) % 4 || !/^[1248]:[0-9a-f]+$/.test(text)) throw new Error('Invalid saved break.');
  const pcm = new Float32Array((text.length-2) / 4);
  for (let i = 0; i < pcm.length; i++) pcm[i] = (parseInt(text.slice(2+4*i, 6+4*i), 16) << 16 >> 16) / 32768;
  return { bars: +text[0], pcm, text };
}

// Locate attacks in 10 ms windows. Favor low-frequency accents for the bass.
export function breakRhythm({ pcm, bars }) {
  const steps = bars * 16;
  const strength = new Float32Array(steps);
  const low = new Float32Array(steps);
  let filter = 0, prev = 0, prevLow = 0;
  for (let i = 0; i < pcm.length; i += 320) {
    let full = 0, bass = 0;
    for (let j = i; j < Math.min(pcm.length, i+320); j++) {
      filter += .035 * (pcm[j] - filter);
      bass += filter * filter;
      full += pcm[j] * pcm[j];
    }
    const step = Math.min(steps-1, Math.round(i * steps / pcm.length));
    strength[step] = Math.max(strength[step], full - prev);
    low[step] = Math.max(low[step], bass - prevLow);
    prev = full;
    prevLow = bass;
  }
  const threshold = Math.max(...strength) * .065;
  const bottom = Math.max(...low);
  return Array.from({ length: bars }, (_, bar) => {
    const hits = Array.from({ length: 16 }, (_, step) => step)
      .filter(step => strength[bar*16+step] > threshold);
    if (!hits.length) hits.push(0);
    const score = step => bottom > .0001 ? low[bar*16+step] : strength[bar*16+step];
    const ranked = [...hits].sort((a,b) => score(b) - score(a));
    const accents = ranked.filter(step => score(step) >= score(ranked[0]) * .28).slice(0, 4).sort((a,b) => a-b);
    return { hits, accents };
  });
}

export function followBreak(pattern, loop) {
  const rhythm = breakRhythm(loop);
  for (const part of pattern.tracks) {
    if (!['drums','bass'].includes(part.role)) continue;
    const drums = part.role === 'drums';
    const original = part.notes;
    part.notes = [];
    for (let bar = 0; bar < pattern.bars; bar++) {
      const { hits, accents } = rhythm[bar % loop.bars];
      const pitch = original.find(n => Math.floor(n.startBeat/4) === bar)?.pitch ?? 36;
      const steps = drums ? hits : accents;
      steps.forEach((step, i) => {
        const accent = accents.includes(step);
        part.notes.push({ startBeat: bar*4 + step/4,
          pitch: drums ? (accent ? 36 : step % 8 === 4 ? 38 : 42) : pitch,
          durationBeats: drums ? .1 : Math.min(.8, ((steps[i+1] ?? 16)-step) * .21),
          velocity: accent ? 102 : 68 });
      });
    }
  }
  return pattern;
}

export function addBreakLane(project, loop) {
  const drums = project.tracks.filter(t => t.role === 'drums');
  if (drums.length > 1) throw new Error('Use a project with a single drum track to sync a break.');
  if (drums[0]?.notes.length) return;
  if (!drums.length && project.tracks.length >= 6) throw new Error('Free a track before adding drums.');
  const lane = drums[0] ?? { role: 'drums', name: 'Break rhythm', notes: [] };
  followBreak({ bars: project.bars, tracks: [lane] }, loop);
  if (!drums.length) project.tracks.push(lane);
}

// Gate at bar boundaries so song sections can drop drums without resetting phase.
export function activeBars(notes, bars) {
  const mask = Array(bars).fill('0');
  for (const n of notes) mask[Math.floor(n.startBeat / 4)] = '1';
  return mask.join('');
}

export function mixBreak(mix, loop, framesPerBeat, part, bars, firstBar = 0) {
  const mask = activeBars(part.notes, bars);
  const { pcm } = loop;
  for (let i = 0; i < mix.length; i++) {
    const bar = i / (4 * framesPerBeat);
    if (mask[Math.floor(bar)] !== '1') continue;
    const position = ((firstBar + bar) % loop.bars) * pcm.length / loop.bars;
    const j = Math.floor(position);
    mix[i] += pcm[j] + ((pcm[j+1] ?? pcm[0]) - pcm[j]) * (position-j);
  }
}
