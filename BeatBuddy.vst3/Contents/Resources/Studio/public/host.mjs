import { activeBars } from './breaks.mjs';
import { buildMidi, sanitiseProject } from './music-core.mjs';
import { mixerLevels } from './editor.mjs';

export function hostSnapshot(project, pattern, sync, kit = '', breakAudio = '') {
  // Allow-list music fields. Provider settings and chat never enter host state.
  const arrangement = sanitiseProject(project);
  const levels = mixerLevels(arrangement.tracks);
  const rows = [];
  let routing = '';
  arrangement.tracks.forEach((part, i) => {
    const { gain, pan } = levels[i];
    if (breakAudio && part.role === 'drums') {
      routing = ['loop', gain, pan, activeBars(part.notes, arrangement.bars)].join(' ');
      return;
    }
    if (!gain) return;
    const kind = { chords: 1, pad: 1, bass: 2, drums: 3 }[part.role] ?? 0;
    for (const n of part.notes) {
      rows.push([n.startBeat, n.durationBeats, n.pitch, kind, +(n.velocity * gain / 112).toFixed(5), pan].join(' '));
    }
  });
  const state = JSON.stringify({ ...(routing && { breakAudio }), ...(kit && { kit }), arrangement, sync, ...(pattern && { pattern: sanitiseProject(pattern) }) });
  const header = [arrangement.bars, arrangement.bpm, Number(sync), rows.length].join(' ');
  const snapshot = header + ' ' + rows.join(' ') + (routing ? ' ' + routing : '') + '\n' + state;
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
