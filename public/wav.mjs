import { renderPreview } from './audio-engine.mjs';
import { mixerLevels } from './editor.mjs';

export function makeMaster(ctx) {
  const master = ctx.createDynamicsCompressor();
  master.threshold.value = -6;
  master.knee.value = 6;
  master.ratio.value = 12;
  master.connect(ctx.destination);
  return master;
}

export function makeSource(ctx, project, part, samples) {
  const frames = Math.ceil(project.bars * 4 * (ctx.sampleRate * 60 / project.bpm));
  const stereo = part.sound && !(samples?.breakLoop && part.role==='drums');
  const buffer = ctx.createBuffer(stereo?2:1, frames, ctx.sampleRate);
  renderPreview({ ...project, tracks: [part] }, ctx.sampleRate, samples, buffer.getChannelData(0), stereo ? buffer.getChannelData(1) : null);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  return source;
}

export function makeChannel(ctx, source, master, level) {
  const gain = ctx.createGain(), pan = ctx.createStereoPanner();
  gain.gain.value = level.gain;
  pan.pan.value = level.pan;
  source.connect(gain).connect(pan).connect(master);
  return { source, gain, pan };
}

// Interleave stereo signed PCM in chunks so long songs need no extra full-size copy.
export function encodeWav(left, right, rate) {
  if (!left.length || left.length !== right.length) throw new Error('Invalid stereo audio.');
  const header = new DataView(new ArrayBuffer(44));
  const word = (offset, value) => header.setUint16(offset, value, true);
  const size = (offset, value) => header.setUint32(offset, value, true);
  function label(offset, text) {
    for (let i = 0; i < text.length; i++) header.setUint8(offset + i, text.charCodeAt(i));
  }
  label(0, 'RIFF'); size(4, 36 + left.length * 4); label(8, 'WAVE');
  label(12, 'fmt '); size(16, 16); word(20, 1); word(22, 2);
  size(24, rate); size(28, rate * 4); word(32, 4); word(34, 16);
  label(36, 'data'); size(40, left.length * 4);
  const chunks = [header];
  const pcm = value => Math.round(Math.min(1, Math.max(-1, value)) * (value < 0 ? 32768 : 32767));
  let audible = false;
  for (let start = 0; start < left.length; start += 65536) {
    const count = Math.min(65536, left.length - start);
    const block = new DataView(new ArrayBuffer(count * 4));
    for (let i = 0; i < count; i++) {
      const l = pcm(left[start + i]), r = pcm(right[start + i]);
      if (l || r) audible = true;
      block.setInt16(i * 4, l, true);
      block.setInt16(i * 4 + 2, r, true);
    }
    chunks.push(block);
  }
  if (!audible) throw new Error('The mix is silent. Check notes, samples, mute, solo and volume.');
  return new Blob(chunks, { type: 'audio/wav' });
}

export async function renderWav(project, rate, samples, progress) {
  const levels = mixerLevels(project.tracks);
  const active = project.tracks.map((part, i) => ({ part, level: levels[i] }))
    .filter(({ part, level }) => part.notes.length && level.gain > 0);
  if (!active.length) throw new Error('No audible tracks. Check mute, solo and volume.');
  const frames = Math.ceil(project.bars * 4 * (rate * 60 / project.bpm));
  const ctx = new OfflineAudioContext(2, frames, rate);
  const master = makeMaster(ctx);
  for (const { part, level } of active) {
    progress('Rendering ' + part.name + '…');
    await new Promise(resolve => setTimeout(resolve, 16));
    const source = makeSource(ctx, project, part, samples);
    makeChannel(ctx, source, master, level);
    source.start(0);
  }
  progress('Mixing stereo WAV…');
  const buffer = await ctx.startRendering();
  return encodeWav(buffer.getChannelData(0), buffer.getChannelData(1), rate);
}
