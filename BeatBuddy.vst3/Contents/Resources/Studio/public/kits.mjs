// Stored kit format shared with Engine.h. Six mono 44.1 kHz PCM16 slots.
export const slots = { kick: 'Kick', snare: 'Snare', clap: 'Clap', hat: 'Closed hat', open: 'Open hat', tom: 'Tom' };
const rate = 44100;
export function guessSlot(path) {
  const tokens = path.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z]+/g, ' ');
  if (/\b(loop|breaks?|breakbeat|bpm)\b/.test(tokens)) return;
  if (/\b(open|oh|ohh|openhats?|hatopen|openhh)\b/.test(tokens)) return 'open';
  if (/\b(claps?|cp|handclaps?)\b/.test(tokens)) return 'clap';
  if (/\b(snares?|sn|sd|rim|rimshot)\b/.test(tokens)) return 'snare';
  if (/\b(kicks?|bd|kd|kickdrum)\b/.test(tokens)) return 'kick';
  if (/\b(hats?|hihats?|closedhats?|hh|ch|chh)\b/.test(tokens)) return 'hat';
  if (/\b(toms?|perc|percussion)\b/.test(tokens)) return 'tom';
}

export function chop(buffer, parts = 1, index = 0) {
  if (![1, 8, 16, 32, 64].includes(parts) || !Number.isInteger(index) || index < 0 || index >= parts)
    throw new Error('Pick a slice within the loop.');
  const length = Math.floor(buffer.length / parts);
  if (!length || length / buffer.sampleRate > 3) throw new Error('Choose a hit under 3 seconds or split the loop into more slices.');
  const mono = new Float32Array(length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) mono[i] += data[index * length + i] / buffer.numberOfChannels;
  }
  if (parts > 1) {
    const fade = Math.min(length, Math.ceil(buffer.sampleRate * .005));
    for (let i = 0; i < fade; i++) mono[length - 1 - i] *= i / fade;
  }
  return mono;
}

function convert(input, from, to) {
  if (from === to) return input;
  const output = new Float32Array(Math.max(1, Math.round(input.length * to / from)));
  for (let i = 0; i < output.length; i++) {
    const t = Math.min(input.length - 1, i * from / to);
    const j = Math.floor(t);
    output[i] = input[j] + ((input[j+1] ?? input[j]) - input[j]) * (t-j);
  }
  return output;
}

export function encodeKit(samples, sampleRate) {
  if (!Object.keys(samples).length) return '';
  return Object.keys(slots).map(slot => {
    if (!samples[slot]) return '';
    const data = convert(samples[slot], sampleRate, rate);
    const pieces = [];
    for (const x of data) pieces.push((Math.round(Math.max(-1, Math.min(1, x)) * 32767) & 65535).toString(16).padStart(4, '0'));
    return pieces.join('');
  }).join(':');
}

export function decodeKit(text, sampleRate) {
  const result = {};
  if (!text) return result;
  const error = new Error('Invalid drum kit. Choose a Beat Buddy kit or project.');
  if (typeof text !== 'string' || text.length > 18 * rate * 4 + 5) throw error;
  const parts = text.split(':');
  if (parts.length !== 6) throw error;
  Object.keys(slots).forEach((slot, i) => {
    const part = parts[i];
    if (!part) return;
    if (part.length % 4 || part.length > 12 * rate || /[^0-9a-f]/.test(part)) throw error;
    const data = new Float32Array(part.length / 4);
    for (let j = 0; j < data.length; j++) data[j] = (parseInt(part.slice(4*j, 4*j+4), 16) << 16 >> 16) / 32768;
    result[slot] = convert(data, rate, sampleRate);
  });
  return result;
}

// Read RIFF metadata before allocating decoded audio. Individual pads and
// whole breaks have tighter duration limits than a loop being sliced.
export function checkWav(bytes, seconds, outputRate) {
  const view = new DataView(bytes);
  const u32 = offset => view.getUint32(offset, true);
  const u16 = offset => view.getUint16(offset, true);
  const tag = offset => String.fromCharCode(...new Uint8Array(bytes, offset, 4));
  const invalid = () => { throw new Error('Choose a complete PCM or floating-point WAV file.'); };
  if (bytes.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') invalid();
  const end = u32(4) + 8;
  if (end > bytes.byteLength) invalid();
  let channels, rate, stride, size = 0, chunks = 0;
  for (let offset = 12; offset + 8 <= end;) {
    if (++chunks > 4096) invalid();
    const id = tag(offset), length = u32(offset + 4), start = offset + 8;
    if (start + length > end) invalid();
    if (id === 'fmt ') {
      if (length < 16 || channels) invalid();
      const type = u16(start);
      if (type === 65534 && length < 40) invalid();
      const format = type === 65534 ? u16(start + 24) : type;
      channels = u16(start + 2);
      rate = u32(start + 4);
      stride = u16(start + 12);
      const bits = u16(start + 14);
      if (channels < 1 || channels > 8 || rate < 8000 || rate > 384000 ||
          stride !== channels * bits / 8 ||
          !(format === 1 && [8,16,24,32].includes(bits) || format === 3 && [32,64].includes(bits))) invalid();
    } else if (id === 'data') {
      if (size || !length) invalid();
      size = length;
    }
    offset = start + length + length % 2;
  }
  if (!stride || !size || size % stride) invalid();
  const duration = size / stride / rate;
  if (duration > seconds) throw new Error('Choose a shorter WAV or use the loop slicer.');
  if (duration * outputRate * channels * 4 > 96 * 1024 * 1024) throw new Error('Choose a shorter WAV or fewer audio channels.');
  return duration;
}
