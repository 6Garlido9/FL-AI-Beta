import { soundBank } from './audio-engine.mjs';
import { params } from './tones.mjs';
import { activeBars } from './breaks.mjs';
import { buildMidi, sanitiseProject } from './music-core.mjs';
import { mixerLevels } from './editor.mjs';

// 0 plays locally, 1..16 are DAW channels, 17 uses the live guest slot.
// Preserve the original low two voice bits so unassigned tracks and old
// projects keep their sound. A sampled break always stays in the audio path.
export function trackRoutes(project, routes, hasBreak = false) {
  return project.tracks.map((t, i) => {
    const n = routes?.[i];
    return Number.isInteger(n) && n >= 1 && n <= 17 && !(hasBreak && t.role === 'drums') ? n : 0;
  });
}

export function hostSnapshot(project, pattern, sync, kit = '', breakAudio = '', routes = []) {
  // Allow-list music fields. Provider settings and chat never enter host state.
  const arrangement = sanitiseProject(project);
  const levels = mixerLevels(arrangement.tracks);
  const outputs = trackRoutes(arrangement, routes, !!breakAudio);
  const rows = [], banks = [];
  let routing = '';
  arrangement.tracks.forEach((part, i) => {
    const { gain, pan } = levels[i];
    if (breakAudio && part.role === 'drums') {
      routing = ['loop', gain, pan, activeBars(part.notes, arrangement.bars)].join(' ');
      return;
    }
    if(part.sound){
      const zones=soundBank(part.sound);
      banks.push([i,part.role==='drums'?1:0,...params(part.sound),zones.length,
        ...zones.flatMap(z=>[z.lo,z.hi,z.root,z.loop,z.pcm])].join(' '));
    }
    if (!gain) return;
    const kind = { chords: 1, pad: 1, bass: 2, drums: 3 }[part.role] ?? 0;
    for (const n of part.notes) {
      rows.push([n.startBeat, n.durationBeats, n.pitch, kind + outputs[i] * 4 + (part.sound ? (i+1)*72 : 0), +(n.velocity * gain / 112).toFixed(5), pan].join(' '));
    }
  });
  const state = JSON.stringify({ ...(routing && { breakAudio }), ...(kit && { kit }), arrangement, sync, ...(outputs.some(Boolean) && { routes: outputs }), ...(pattern && { pattern: sanitiseProject(pattern) }) });
  const header = [arrangement.bars, arrangement.bpm, Number(sync), rows.length].join(' ');
  const snapshot = header + ' ' + rows.join(' ') + (routing ? ' ' + routing : '') + (banks.length ? ' banks ' + banks.length + ' ' + banks.join(' ') : '') + '\n' + state;
  if (new TextEncoder().encode(snapshot).length > 8 * 1024 * 1024) {
    throw new Error('Project exceeds the plug-in state limit. Save the project as JSON.');
  }
  return 'state:' + snapshot;
}

export function dragMessage(project, part) {
  const tracks = part === 'all' ? project.tracks : [project.tracks[Number(part)]];
  const bytes = buildMidi({ ...project, tracks });
  return 'midi:' + Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
}
