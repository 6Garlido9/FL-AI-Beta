import { RATE, encodePCM, params, synthBank, shape, playTone, ambience } from './tones.mjs';
import { mixBreak } from './breaks.mjs';
// Render one-shots once per kit, then mix at sample offsets for stable timing.
const tau = Math.PI * 2;
const { sin, exp, tanh } = Math;
const kits = {
  // Kick fundamental, tail in seconds, snare body, cymbal brightness
  trap: [49, .15, 196, .93], drill: [46, .13, 184, .86],
  lofi: [58, .10, 168, .38], boom: [61, .095, 182, .62],
  house: [52, .14, 220, .88], techno: [48, .18, 195, .98],
  jungle: [62, .08, 214, .82], phonk: [54, .12, 208, .75], dnb: [66, .075, 225, .91]
};

export function drumSlot(pitch) {
  if (pitch === 35 || pitch === 36) return 'kick';
  if (pitch === 39) return 'clap';
  if (pitch === 42 || pitch === 44) return 'hat';
  if (pitch === 46 || pitch >= 49) return 'open';
  if ([41, 43, 45, 47, 48].includes(pitch)) return 'tom';
  return 'snare';
}

export function drumSample(slot, genre, rate) {
  const [base, tail, body, bright] = kits[genre] || kits.boom;
  const length = { kick: .85, clap: .42, snare: .42, tom: .44, open: .58, hat: .12 }[slot];
  const data = new Float32Array(Math.ceil(rate * length));
  let state = 7919, low = 0, mid = 0, prev = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const noise = state / 2147483648 - 1;
    low += .13 * (noise - low);
    mid += .51 * (noise - mid);
    const snap = mid - low;
    let x;
    if (slot === 'kick') {
      const phase = tau * (base * t + 2.45 * (1 - exp(-t * 64)) + .29 * (1 - exp(-t * 440)));
      x = .87 * tanh((genre === 'phonk' ? 3.8 : 1.65) * sin(phase) * exp(-t / tail))
        + .28 * noise * exp(-t * 350);
    } else if (slot === 'snare' || slot === 'tom') {
      const tom = slot === 'tom';
      const phase = tau * ((tom ? 115 : body) * t + .7 * (1 - exp(-t * 95)));
      x = (.49 * sin(phase) + .21 * sin(phase * 1.57)) * exp(-t * (tom ? 12 : 22))
        + (tom ? .14 : 1.05) * (snap + bright * .35 * (noise - mid)) * exp(-t * 15);
    } else if (slot === 'clap') {
      const burst = t < .033 ? exp(-240 * (t % .011)) : .68 * exp(-16 * (t - .033));
      x = 1.32 * snap * burst + .11 * sin(tau * body * t) * exp(-45 * t);
    } else {
      const metal = sin(tau * 4231 * t) * sin(tau * 7471 * t) + sin(tau * 9383 * t);
      x = ((noise - prev) * .34 + metal * .085) * bright * exp(-t * (slot === 'open' ? 9 : 61));
    }
    prev = noise;
    data[i] = x * Math.min(1, i / 8, (data.length - i) / 96);
  }
  return data;
}

function instrument(role, pitch, seconds, genre, rate) {
  const bass = role === 'bass';
  const lead = role === 'melody' || role === 'arp';
  const freq = 440 * 2 ** ((pitch - 69) / 12);
  const data = new Float32Array(Math.ceil((seconds + (bass ? .018 : .14)) * rate));
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    const phase = tau * freq * t;
    const env = Math.min(1, t / (bass ? .006 : .012), (data.length - i) / (rate * (bass ? .018 : .14)));
    let x;
    if (bass) {
      const p = phase + 1.5 * (1 - exp(-65 * t));
      x = .42 * tanh((genre === 'phonk' ? 3 : 1.35) * (sin(p) + .29 * sin(2 * p) + .12 * sin(3 * p))) * exp(-.85 * t);
    } else if (lead) {
      const bell = genre === 'phonk';
      x = .26 * (sin(phase + 1.25 * sin(phase * 2.01) * exp(-12 * t))
        + (bell ? .65 : .16) * sin(phase * (bell ? 1.48 : 3))) * exp(-(bell ? 8 : 3.2) * t);
    } else {
      x = .105 * (sin(phase) + .55 * sin(phase * 1.003) + .32 * sin(phase * 2) * exp(-4 * t)) * exp(-1.1 * t);
    }
    data[i] = env * x;
  }
  return data;
}

const kitsPCM=new Map();
const slots=['kick','snare','clap','hat','open','tom'];
export function soundBank(s) {
  if(s.id==='sample')return shape(s,s.zones);
  if(!Object.hasOwn(kits,s.id))return shape(s,synthBank(s.id));
  if(!kitsPCM.has(s.id)){
    kitsPCM.set(s.id,slots.map((slot,i)=>{
      const data=drumSample(slot,s.id,RATE);
      for(let j=0;j<data.length;j++){
        const t=j/RATE;
        if(i===0)data[j]+=.16*sin(tau*(kits[s.id][0]*2*t+.45*(1-exp(-t*190))))*exp(-18*t);
        if(i===1)data[j]+=.2*sin(tau*kits[s.id][2]*1.18*t)*exp(-25*t);
        if(i===3||i===4)data[j]+=.07*sin(tau*5123*t)*sin(tau*3217*t)*exp(-t*(i===3?40:8));
      }
      return {lo:i,hi:i,root:60,loop:0,pcm:encodePCM(data)};
    }));
  }
  return shape(s,kitsPCM.get(s.id));
}
export function renderPreview(project, rate, samples = {}, destination, stereo) {
  const beat = rate * 60 / project.bpm;
  const mix = destination ?? new Float32Array(Math.ceil(project.bars * 4 * beat));
  const cache = new Map();
  for (const track of project.tracks) {
    const drums = track.role === 'drums';
    if (drums && samples.breakLoop) {
      mixBreak(mix, samples.breakLoop, beat, track, project.bars, project.firstBar);
      continue;
    }
    const notes = [...track.notes].sort((a, b) => a.startBeat - b.startBeat);
    let nextHat = mix.length;
    const bank=track.sound && soundBank(track.sound);
    const controls=bank && params(track.sound);
    const dry=bank && project.tracks.length>1 ? new Float32Array(mix.length) : mix;
    for (let n = notes.length - 1; n >= 0; n--) {
      const note = notes[n];
      const start = Math.round(note.startBeat * beat);
      const slot = drums && drumSlot(note.pitch);
      if(bank && !samples[slot]){
        const zone=drums?bank[slots.indexOf(slot)]:bank.find(z=>note.pitch>=z.lo && note.pitch<=z.hi);
        playTone(dry,rate,start,slot==='open'?nextHat:mix.length,zone,controls,note,note.durationBeats*60/project.bpm,notes[n-1]?.pitch??note.pitch,drums);
        if(slot==='open'||slot==='hat')nextHat=start;
        continue;
      }
      const id = slot || [track.role, note.pitch, note.durationBeats].join('/');
      let source = cache.get(id);
      if (!source) {
        source = drums ? samples[slot] || drumSample(slot, project.genre, rate)
          : instrument(track.role, note.pitch, note.durationBeats * 60 / project.bpm, project.genre, rate);
        // Imported projects can have a different duration for every note.
        if (drums || (cache.size < 96 && source.length <= rate * 2)) cache.set(id, source);
      }
      const end = slot === 'open' ? nextHat : mix.length;
      if (slot === 'open' || slot === 'hat') nextHat = start;
      const count = Math.min(source.length, end - start);
      const level = note.velocity / 112;
      for (let j = 0; j < count; j++) {
        dry[start + j] += source[j] * level * Math.min(1, (count - j) / 96);
      }
    }
    if(bank){
      ambience(dry,rate,controls,stereo);
      if(dry!==mix)for(let i=0;i<dry.length;i++)mix[i]+=dry[i];
    }
  }
  for (let i = 0; i < mix.length; i++) mix[i] = .94 * tanh(1.3 * mix[i]);
  if(stereo)for(let i=0;i<mix.length;i++)stereo[i]=.94*tanh(1.3*stereo[i]);
  return mix;
}
