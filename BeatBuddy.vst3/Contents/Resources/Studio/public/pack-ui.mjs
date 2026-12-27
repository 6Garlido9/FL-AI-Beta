import { checkWav, slots, guessSlot, chop, encodeKit, decodeKit } from './kits.mjs';

export function initPacks(context, apply, download) {
  const el = id => document.getElementById(id);
  const status = text => { el('kit-status').textContent = text; };
  const selects = {};
  let files = [], current = {}, encoded = '', revision = 0, preview;
  const rate = () => context().sampleRate;
  function play(data) {
    const ctx = context();
    ctx.resume();
    preview?.stop();
    preview = ctx.createBufferSource();
    preview.buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
    preview.buffer.copyToChannel(data, 0);
    const volume = ctx.createGain();
    volume.gain.value = .45;
    preview.connect(volume).connect(ctx.destination);
    preview.start();
  }

  function commit(next, label, kit) {
    current = next;
    encoded = kit ?? encodeKit(next, rate());
    el('kit-count').textContent = Object.keys(next).length + ' of 6 custom';
    el('save-kit').disabled = !encoded;
    for (const [slot, select] of Object.entries(selects)) {
      select.nextElementSibling.disabled = !next[slot];
      if (!next[slot]) select.value = '';
      else if (!select.value) {
        select.add(new Option('Saved hit', 'stored'));
        select.value = 'stored';
      }
      select.dataset.last = select.value;
    }
    status(label);
    apply(next);
  }
  async function decode(file, seconds = 3) {
    if (!file || file.size > 24 * 1024 * 1024) throw new Error('Choose a WAV under 24 MB.');
    const bytes = await file.arrayBuffer();
    checkWav(bytes, seconds, rate());
    try { return await context().decodeAudioData(bytes); }
    catch { throw new Error('Cannot read ' + file.name + '. Choose a playable WAV.'); }
  }

  for (const [slot, label] of Object.entries(slots)) {
    const row = document.createElement('div');
    row.className = 'pad-row';
    const name = document.createElement('label');
    name.textContent = label;
    const select = selects[slot] = document.createElement('select');
    select.id = name.htmlFor = 'pad-' + slot;
    select.add(new Option('Built-in', ''));
    const listen = document.createElement('button');
    listen.type = 'button';
    listen.textContent = '▶';
    listen.setAttribute('aria-label', 'Hear custom ' + label);
    listen.disabled = true;
    listen.onclick = () => play(current[slot]);
    select.onchange = async () => {
      const choice = select.value;
      const token = ++revision;
      select.value = select.dataset.last || '';
      try {
        if (choice && choice !== 'stored' && /break|loop|bpm/i.test(files[Number(choice)].name)) {
          el('break-file').value = choice;
          el('break-file').dispatchEvent(new Event('change'));
          throw new Error('Use Sync to beat for a whole break or assign a slice below. A pad would retrigger the entire file.');
        }
        const data = choice === '' ? null : choice === 'stored' ? select.stored : chop(await decode(files[Number(choice)]));
        if (token !== revision) return;
        const next = { ...current };
        if (data) next[slot] = data;
        else delete next[slot];
        select.value = choice;
        commit(next, label + ' updated.');
      } catch (e) { if (token === revision) status(e.message); }
    };
    row.append(name, select, listen);
    el('sample-slots').append(row);
    el('slice-slot').add(new Option(label, slot));
  }

  function menu(select, list) {
    select.replaceChildren(new Option('Built-in', ''));
    for (const [i, file] of list.entries()) select.add(new Option(file.webkitRelativePath || file.name, i));
  }
  function stored(slot, data, name) {
    const select = selects[slot];
    select.querySelector('[value="stored"]')?.remove();
    select.stored = data;
    select.add(new Option(name, 'stored'));
    select.value = 'stored';
  }
  async function importFiles(input) {
    const list = [...input.files].filter(f => /\.(wav|vaw)$/i.test(f.name));
    input.value = '';
    if (!list.length) return status('No WAVs found. Unzip the pack and select its folder.');
    const token = ++revision;
    const chosen = {}, next = { ...current };
    const limited = list.slice(0, 512);
    status('Matching drum names…');
    for (const [i, file] of limited.entries()) {
      if (/break|loop|bpm/i.test(file.name)) continue;
      const slot = guessSlot(file.name) || guessSlot(file.webkitRelativePath || '');
      if (!slot || chosen[slot] !== undefined) continue;
      try {
        next[slot] = chop(await decode(file));
        chosen[slot] = i;
      } catch { /* Skip unusable hits without losing a working pad. */ }
      if (token !== revision) return;
      if (Object.keys(chosen).length === 6) break;
    }
    files = limited;
    for (const [slot, select] of Object.entries(selects)) {
      menu(select, files);
      if (chosen[slot] !== undefined) select.value = String(chosen[slot]);
      else if (current[slot]) stored(slot, current[slot], 'Previous hit');
    }
    const source = el('break-file');
    menu(source, files);
    source.options[0].text = 'Choose a loop';
    source.value = String(files.findIndex(file => /loop|break|bpm/i.test(file.name)));
    if (!source.value) source.value = files.length === 1 ? '0' : '';
    source.dispatchEvent(new Event('change'));
    commit(next, files.length + ' WAVs' + (list.length > 512 ? ' (first 512 only)' : '') + ' · ' + Object.keys(chosen).length +
      ' matched. Unmatched pads keep their sound. Pick files below or slice a loop.');
  }
  for (const id of ['pack-folder','pack-files']) el(id).onchange = e => importFiles(e.target);
  el('slice-count').onchange = () => {
    el('slice-index').max = el('slice-count').value;
    el('slice-index').value = Math.min(Number(el('slice-index').value), Number(el('slice-count').value));
  };
  async function slice(assign) {
    const source = el('break-file').value;
    if (!source) return status('Add WAVs first, then choose a loop.');
    const slot = el('slice-slot').value;
    const parts = Number(el('slice-count').value), index = Number(el('slice-index').value) - 1;
    const token = ++revision;
    try {
      const data = chop(await decode(files[Number(source)], 3 * parts), parts, index);
      if (token !== revision) return;
      play(data);
      if (assign) {
        stored(slot, data, 'Slice ' + (index+1) + ' · ' + files[Number(source)].name);
        commit({ ...current, [slot]: data }, 'Slice assigned to ' + slots[slot] + '.');
      } else status('Playing slice ' + (index+1) + ' of ' + parts + '.');
    } catch (e) { if (token === revision) status(e.message); }
  }
  el('slice-play').onclick = () => slice(false);
  el('slice-use').onclick = () => slice(true);

  function restore(kit = '') {
    const next = kit ? decodeKit(kit, rate()) : {};
    revision++;
    for (const [slot, select] of Object.entries(selects)) {
      menu(select, files);
      select.stored = null;
      if (next[slot]) stored(slot, next[slot], 'Saved hit');
    }
    commit(next, kit ? 'Saved kit restored.' : 'Built-in drums ready.', kit);
  }
  el('save-kit').onclick = () => download(new Blob([JSON.stringify({ kit: encoded })], { type: 'application/json' }), 'Beat-Buddy.kit.json');
  el('load-kit').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error();
      const { kit } = JSON.parse(await file.text());
      if (!kit) throw new Error();
      restore(kit);
    } catch { status('Choose a saved .kit.json file. Your pads are unchanged.'); }
  };
  el('reset-kit').onclick = () => restore();
  return { restore, async readLoop() {
    const index = el('break-file').value;
    if (!index) return null;
    const file = files[Number(index)];
    return { buffer: await decode(file, 24), name: file.name };
  }, get kit() { return encoded; } };
}
