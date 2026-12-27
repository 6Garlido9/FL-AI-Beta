import { maxTrackNotes, trackMix } from './music-core.mjs';

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const drumNames = { 36: 'Kick', 38: 'Snare', 39: 'Clap', 42: 'Hat', 46: 'Open', 45: 'Tom' };
const noteName = pitch => ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][pitch % 12] + (Math.floor(pitch / 12) - 1);

export function editNotes(notes, original, patch, bars) {
  const result = notes.filter(note => note !== original);
  if (patch) {
    const startBeat = clamp(patch.startBeat, 0, bars * 4 - .05);
    const note = {
      pitch: clamp(Math.round(patch.pitch), 0, 127), startBeat,
      velocity: clamp(Math.round(patch.velocity), 1, 127),
      durationBeats: clamp(patch.durationBeats, .05, Math.min(8, bars * 4 - startBeat))
    };
    if (result.some(n => n.pitch === note.pitch && Math.abs(n.startBeat - startBeat) < 1 / 960)) {
      throw new Error('That pitch already starts here.');
    }
    result.push(note);
  }
  return result.sort((a, b) => a.startBeat - b.startBeat);
}

export function copyBar(notes, bar, bars) {
  if (bar + 1 >= bars) throw new Error('Choose a bar before the last one.');
  const inBar = (note, index) => Math.floor(note.startBeat / 4) === index;
  const copies = notes.filter(n => inBar(n, bar)).map(n => ({
    ...n, startBeat: n.startBeat + 4, durationBeats: Math.min(n.durationBeats, bars * 4 - n.startBeat - 4)
  }));
  return [...notes.filter(n => !inBar(n, bar + 1)), ...copies].sort((a,b) => a.startBeat - b.startBeat);
}

export function mixerLevels(tracks) {
  const solo = tracks.some(track => track.mix?.solo);
  return tracks.map(track => {
    const mix = trackMix(track.mix);
    return { gain: mix.mute || (solo && !mix.solo) ? 0 : mix.volume / 100, pan: mix.pan / 100 };
  });
}

export function createEditor({ changed, mixChanged, report }) {
  const id = name => document.getElementById(name);
  const el = (parent, tag, cls, text = '') => {
    const node = document.createElement(tag);
    node.className = cls;
    node.textContent = text;
    if (tag === 'button') node.type = 'button';
    parent.append(node);
    return node;
  };
  const board = id('roll-board'), scroll = id('roll-scroll'), trackSelect = id('edit-track');
  const barSelect = id('edit-bar'), grid = id('edit-grid'), velocity = id('edit-velocity');
  const length = id('edit-length'), remove = id('edit-delete'), copy = id('copy-bar');
  const undo = id('edit-undo'), redo = id('edit-redo');
  let project, index = 0, bar = 0, selected = null, cursor;
  const past = [], future = [];
  const track = () => project.tracks[index];
  const steps = () => Number(grid.value);
  const step = () => 4 / steps();
  const drums = () => track().role === 'drums';

  function commit(notes, target = null) {
    if (notes.length > (project.sections ? 8192 : maxTrackNotes)) return report('This track is full. Delete some notes first.');
    past.push({ index, bar, notes: track().notes });
    if (past.length > 80) past.shift();
    future.length = 0;
    track().notes = notes;
    selected = target;
    update();
  }

  function edit(original, patch) {
    try {
      const notes = editNotes(track().notes, original, patch, project.bars);
      const target = patch && notes.find(n => !track().notes.includes(n));
      commit(notes, target);
    } catch (error) { report(error.message); draw(); }
  }

  function travel(from, to) {
    const state = from.pop();
    if (!state) return;
    index = state.index;
    bar = state.bar;
    to.push({ index, bar, notes: track().notes });
    track().notes = state.notes;
    selected = null;
    update(true);
  }

  function update(center = false) {
    changed(index);
    draw(center);
  }

  function select(note) {
    selected = note;
    remove.disabled = !note;
    if (note) {
      velocity.value = note.velocity;
      length.value = +note.durationBeats.toFixed(4);
    }
    id('velocity-value').textContent = velocity.value;
  }

  function pianoNote(row, note) {
    const block = el(row, 'button', 'roll-note');
    block.title = noteName(note.pitch) + ' · velocity ' + note.velocity;
    block.setAttribute('aria-label', block.title);
    block.classList.toggle('picked', note === selected);
    block.style.left = (note.startBeat - bar * 4) * 25 + '%';
    block.style.width = note.durationBeats * 25 + '%';
    block.style.opacity = .46 + .54 * note.velocity / 127;
    const edge = el(block, 'span', 'resize-edge');
    block.onclick = event => {
      event.stopPropagation();
      if (event.detail === 0) { select(note); draw(); }
    };
    block.oncontextmenu = event => { event.preventDefault(); edit(note, null); };
    block.onpointerdown = event => {
      if (event.button !== 0) return;
      event.stopPropagation();
      const resize = event.target === edge;
      const unit = row.getBoundingClientRect().width / steps();
      block.setPointerCapture(event.pointerId);
      let patch;
      block.onpointermove = move => {
        const dx = Math.round((move.clientX - event.clientX) / unit);
        const dy = Math.round((move.clientY - event.clientY) / row.offsetHeight);
        patch = { ...note };
        if (resize) {
          patch.durationBeats = clamp(note.durationBeats + dx * step(), .05, Math.min(8, project.bars * 4 - note.startBeat));
          block.style.width = patch.durationBeats * 25 + '%';
        } else {
          patch.startBeat = clamp(note.startBeat + dx * step(), bar * 4, bar * 4 + 3.95);
          patch.pitch = clamp(note.pitch - dy, 0, 127);
          block.style.left = (patch.startBeat - bar * 4) * 25 + '%';
          block.style.transform = 'translateY(' + (note.pitch - patch.pitch) * row.offsetHeight + 'px)';
        }
        block.style.zIndex = '4';
      };
      block.onpointercancel = () => draw();
      block.onpointerup = () => {
        if (patch && (note.startBeat !== patch.startBeat || note.pitch !== patch.pitch ||
            note.durationBeats !== patch.durationBeats)) edit(note, patch);
        else { select(note); draw(); }
      };
    };
  }

  function drumRow(row, pitch, notes) {
    for (let i = 0; i < steps(); i++) {
      const hits = notes.filter(n => Math.min(steps() - 1, Math.round((n.startBeat - bar * 4) / step())) === i);
      const pad = el(row, 'button', 'drum-pad', hits.length > 1 ? String(hits.length) : '');
      pad.setAttribute('aria-label', (drumNames[pitch] || noteName(pitch)) + ' step ' + (i + 1));
      pad.setAttribute('aria-pressed', String(!!hits.length));
      pad.classList.toggle('picked', hits.includes(selected));
      const hit = hits[0];
      if (hit) pad.style.opacity = .55 + hit.velocity / 285;
      pad.onclick = event => {
        if (hit && event.shiftKey) { select(hit); draw(); }
        else if (hit) edit(hit, null);
        else edit(null, { pitch, startBeat: bar * 4 + i * step(), durationBeats: .12, velocity: +velocity.value });
      };
    }
  }

  function draw(center = false) {
    trackSelect.value = index;
    barSelect.value = bar;
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    copy.disabled = bar === project.bars - 1;
    select(selected);
    const drum = drums();
    id('length-label').hidden = drum;
    id('edit-mode').textContent = drum ? 'Drum sequencer' : 'Piano roll';
    id('edit-hint').textContent = drum
      ? 'Click to toggle a hit. Shift-click selects its velocity. Numbers show stacked hits. Use 1/32 for rolls.'
      : 'Click to add. Drag notes to move or pull the right edge to resize. Right-click to delete. Scroll for other pitches.';
    const top = scroll.scrollTop, left = scroll.scrollLeft;
    board.replaceChildren();
    board.style.setProperty('--steps', steps());
    board.style.minWidth = 62 + steps() * 21 + 'px';
    const ruler = el(board, 'div', 'roll-ruler');
    el(ruler, 'span', 'pitch-label', 'Bar ' + (bar + 1));
    for (let i = 1; i <= 4; i++) el(ruler, 'span', 'roll-beat', String(i));
    const visible = track().notes.filter(n => Math.floor(n.startBeat / 4) === bar);
    const pitches = drum ? [...new Set([46, 42, 39, 38, 45, 36, ...track().notes.map(n => n.pitch)])]
      : Array.from({ length: 128 }, (_, i) => 127 - i);
    for (const pitch of pitches) {
      const line = el(board, 'div', 'roll-line');
      const label = noteName(pitch);
      line.classList.toggle('black-key', !drum && label.includes('#'));
      el(line, 'span', 'pitch-label', drum ? drumNames[pitch] || label : label);
      const row = el(line, 'div', drum ? 'step-lane' : 'key-lane');
      const notes = visible.filter(n => n.pitch === pitch);
      if (drum) drumRow(row, pitch, notes);
      else {
        for (const note of notes) pianoNote(row, note);
        row.onclick = event => {
          if (event.target !== row) return;
          const rect = row.getBoundingClientRect();
          const cell = clamp(Math.floor((event.clientX - rect.left) / rect.width * steps()), 0, steps() - 1);
          edit(null, { pitch, startBeat: bar * 4 + cell * step(), durationBeats: +length.value || step(), velocity: +velocity.value });
        };
      }
    }
    cursor = el(board, 'div', 'edit-cursor');
    cursor.hidden = true;
    const focusPitch = visible.length ? visible.reduce((n, hit) => n + hit.pitch, 0) / visible.length : track().role === 'bass' ? 36 : 64;
    scroll.scrollTop = center ? (drum ? 0 : (127 - focusPitch) * 20 - 90) : top;
    scroll.scrollLeft = center ? 0 : left;
  }

  function mixer() {
    const parent = id('mixer');
    parent.replaceChildren();
    project.tracks.forEach((part, i) => {
      const row = el(parent, 'div', 'mix-strip');
      const name = el(row, 'button', 'mix-name', part.name);
      name.title = 'Edit ' + part.name;
      name.onclick = () => open(i);
      const mix = trackMix(part.mix);
      function set(field, value) {
        mix[field] = value;
        part.mix = mix;
        mixChanged();
      }
      for (const field of ['mute', 'solo']) {
        const button = el(row, 'button', 'mix-' + field, field === 'mute' ? 'M' : 'S');
        button.title = field + ' ' + part.name;
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', String(mix[field]));
        button.onclick = () => {
          set(field, !mix[field]);
          button.setAttribute('aria-pressed', String(mix[field]));
        };
      }
      for (const field of ['volume', 'pan']) {
        const volume = field === 'volume';
        const label = el(row, 'label', 'mix-param', volume ? 'Vol' : 'Pan');
        const slider = el(label, 'input', '');
        slider.type = 'range';
        slider.min = volume ? 0 : -100;
        slider.max = volume ? 150 : 100;
        slider.value = mix[field];
        slider.setAttribute('aria-label', part.name + ' ' + field);
        const output = el(label, 'output', '');
        const display = () => {
          const n = Number(slider.value);
          output.textContent = volume ? n + '%' : n === 0 ? 'C' : (n < 0 ? 'L' : 'R') + Math.abs(n);
        };
        slider.oninput = () => { set(field, +slider.value); display(); };
        slider.ondblclick = () => { slider.value = volume ? 100 : 0; slider.oninput(); };
        display();
      }
    });
  }

  function open(i, page = bar) {
    index = i;
    bar = page;
    selected = null;
    length.value = .5;
    draw(true);
  }

  undo.onclick = () => travel(past, future);
  redo.onclick = () => travel(future, past);
  grid.onchange = () => draw();
  trackSelect.onchange = () => open(+trackSelect.value);
  barSelect.onchange = () => open(index, +barSelect.value);
  remove.onclick = () => { if (selected) edit(selected, null); };
  copy.title = 'Replace the next bar on this track. Undo restores it.';
  copy.onclick = () => commit(copyBar(track().notes, bar, project.bars));
  velocity.oninput = () => { id('velocity-value').textContent = velocity.value; };
  velocity.onchange = () => {
    if (selected) edit(selected, { ...selected, velocity: +velocity.value });
  };
  length.onchange = () => {
    length.value = clamp(+length.value || step(), .05, 8);
    if (selected) edit(selected, { ...selected, durationBeats: +length.value });
  };
  id('editor').onkeydown = event => {
    if (event.target.tagName === 'INPUT' || event.target.tagName === 'SELECT') return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      (event.shiftKey ? redo : undo).click();
    }
    if (event.key === 'Delete') remove.click();
  };
  return {
    open,
    load(value) {
      project = value;
      past.length = future.length = 0;
      id('editor').hidden = false;
      trackSelect.replaceChildren(...value.tracks.map((t, i) => new Option(t.name, i)));
      barSelect.replaceChildren(...Array.from({ length: value.bars }, (_, i) => new Option('Bar ' + (i + 1), i)));
      mixer();
      open(0, 0);
    },
    position(beat) {
      if (!cursor) return;
      cursor.hidden = beat == null || Math.floor(beat / 4) !== bar;
      if (!cursor.hidden) cursor.style.left = 'calc(62px + (100% - 62px) * ' + ((beat % 4) / 4) + ')';
    }
  };
}
