import { initLibrary } from './library.mjs';
import { guessBars, prepareBreak, restoreBreak, followBreak, addBreakLane } from './breaks.mjs';
import { initPacks } from './pack-ui.mjs';
import { ideaKey, shapeIdea, practice, lyricText } from './workshops.mjs';
import { createEditor, mixerLevels } from './editor.mjs';
import { providers, dailyLimits, requestPlan } from './providers.mjs';
import { arrangeSong, sectionTrack } from './song.mjs';
import { hostSnapshot, dragMessage, trackRoutes } from './host.mjs';
import { makeChannel, makeMaster, makeSource, renderWav } from './wav.mjs';
import { styles, buildMidi, makeOfflineSketch, sanitiseProject } from './music-core.mjs';

const $ = selector => document.querySelector(selector);
const byId = id => document.getElementById(id);

const ui = {
  apiKey: byId('api-key'), model: byId('model'), bpm: byId('bpm'), key: byId('key'),
  scale: byId('scale'), bars: byId('bars'), swing: byId('swing'), prompt: byId('prompt'),
  generate: byId('generate'), offlineGenerate: byId('offline-generate'), preview: byId('preview'), stopPreview: byId('stop-preview'),
  exportMidi: byId('export-midi'), saveProject: byId('save-project'), openProject: byId('open-project'),
  title: byId('project-title'), summary: byId('summary'), status: byId('status'),
  arrangement: byId('arrangement'), progression: byId('progression'), trackCount: byId('track-count'),
  meter: byId('meter-label'), tempo: byId('tempo-label'), promptCount: byId('prompt-count'),
  aiCoach: byId('ai-coach'), offlineCoach: byId('offline-coach'), coachStatus: byId('coach-status'),
  coachResult: byId('coach-result'), exportRecipes: byId('export-recipes'),
  ideaPrompt: byId('idea-prompt'), ideaEnergy: byId('idea-energy'), ideaVocal: byId('idea-vocal'),
  ideasOutput: byId('ideas-output'), ideasStatus: byId('ideas-status'),
  lessonTopic: byId('lesson-topic'), lessonLevel: byId('lesson-level'), lessonOutput: byId('lesson-output'), lessonStatus: byId('lesson-status'),
  lyricsTheme: byId('lyrics-theme'), lyricsStyle: byId('lyrics-style'), lyricsMood: byId('lyrics-mood'),
  lyricsLanguage: byId('lyrics-language'), lyricsStructure: byId('lyrics-structure'), lyricsOutput: byId('lyrics-output'), lyricsStatus: byId('lyrics-status'), copyLyrics: byId('copy-lyrics'),
  pluginBrief: byId('plugin-brief'), pluginKind: byId('plugin-kind'), pluginUse: byId('plugin-use'),
  pluginOutput: byId('plugin-output'), pluginStatus: byId('plugin-status'), exportBlueprint: byId('export-blueprint'),
  chatMessages: byId('chat-messages'), chatInput: byId('chat-input'), chatForm: byId('chat-form'),
  chatSend: byId('chat-send'), chatClear: byId('chat-clear'), chatStatus: byId('chat-status'), chatCount: byId('chat-count')
};

let project = null;
let routes = [], routedParts = [];
function routeKeys(value) {
  return value.tracks.map((t,i,all) => t.role + ':' + all.slice(0,i).filter(p => p.role === t.role).length);
}

function showOutputs(value) {
  const keys = routeKeys(value);
  routes = trackRoutes(value, keys.map(k => routes[routedParts.indexOf(k)]), !!activeBreak);
  routedParts = keys;
  byId('outputs').replaceChildren(...value.tracks.map((part,i) => {
    const label = document.createElement('label');
    label.textContent = part.name;
    const select = document.createElement('select');
    select.add(new Option('Beat Buddy', '0'));
    select.add(new Option('Hosted VST3', '17'));
    for (let ch=1; ch<=16; ch++) select.add(new Option('MIDI ' + ch, String(ch)));
    select.value = String(routes[i]);
    if (activeBreak && part.role === 'drums') {
      select.options[0].text = 'WAV break';
      select.disabled = true;
    }
    select.onchange = () => {
      routes[i] = Number(select.value);
      sendToHost();
      if (routes[i] === 17 && byId('guest-remove').disabled) setStatus('Load a VST3 to replace the built-in sound.');
    };
    label.append(select);
    return label;
  }));
}
let audioContext = null;
let playing = null;
let samples = {};
let activeBreak = null;
const locks = new Set();
for (const [id, style] of Object.entries(styles)) byId('genre').add(new Option(style.name, id));
let recommendation = null;
let previousDraft = null;
let currentBlueprint = null;
let chatMessages = [];
const roleLabels = {
  melody: 'Melody', chords: 'Chords', bass: 'Bass', drums: 'Drums', arp: 'Arpeggio', pad: 'Pad'
};

function setStatus(message, kind = 'ready') {
  ui.status.className = `status-card${kind === 'error' ? ' error' : ''}${kind === 'loading' ? ' loading' : ''}`;
  ui.status.replaceChildren();
  const spark = document.createElement('span');
  spark.className = 'status-spark';
  spark.textContent = kind === 'loading' ? '◌' : (kind === 'error' ? '!' : '✹');
  const text = document.createElement('span');
  text.textContent = message;
  ui.status.append(spark, text);
}

function selectedTrackTypes() {
  return [...document.querySelectorAll('.track-chip input:checked')].map(input => input.value);
}

const provider = byId('provider');
const endpoint = byId('base-url');
const modelList = byId('models');
const refresh = byId('refresh-models');
const testButton = byId('test-connection');
let connectionRevision = 0;
let chatRevision = 0;

function aiSettings() {
  return {
    provider: provider.value,
    routerRate: provider.value === 'openrouter' ? byId('router-rate').value : undefined,
    baseUrl: provider.value === 'custom' ? endpoint.value.trim() : undefined,
    apiKey: ui.apiKey.value.trim(),
    model: ui.model.value.trim()
  };
}

function needsKey() {
  return !providers[provider.value].optionalKey && !ui.apiKey.value.trim();
}

function connectionStatus(message, error = false) {
  const status = byId('connection-status');
  status.textContent = message;
  status.classList.toggle('error', error);
}

function invalidateConnection() {
  connectionRevision++;
  const config = providers[provider.value];
  byId('chat-provider').textContent = config.name + (needsKey() ? ' · Key needed' : !ui.model.value.trim() ? ' · Choose model' : ' · ' + ui.model.value.trim());
  refresh.disabled = testButton.disabled = false;
  connectionStatus(providers[provider.value].base || 'Custom server · enter the base URL first');
}

let privacyRevision = 0;
let privacyScope = new AbortController();
let hideTimer;
function concealKey() {
  clearTimeout(hideTimer);
  ui.apiKey.type = 'password';
  byId('toggle-key').setAttribute('aria-label', 'Show API key');
}
function endPrivateSession({ keyEdited = false } = {}) {
  privacyRevision++;
  privacyScope.abort(new Error('AI settings changed. The previous reply was discarded.'));
  privacyScope = new AbortController();
  if (!keyEdited) {
    concealKey();
    ui.apiKey.value = '';
  }
  modelList.replaceChildren();
  if (chatMessages.length || ui.chatSend.disabled || ui.chatMessages.querySelector('.from-user')) resetProducerChat(false);
  if (!keyEdited) setComposer('');
  invalidateConnection();
}
byId('clear-session').onclick = () => {
  byId('ask-cost').checked = true;
  byId('router-rate').value = 'economy';
  endPrivateSession();
  connectionStatus('Key and chat cleared. The selected model is unchanged.');
};
window.addEventListener('pagehide', endPrivateSession);
window.addEventListener('blur', concealKey);
byId('ai-options').addEventListener('toggle', () => { if (!byId('ai-options').open) concealKey(); });

function changeDestination() {
  const config = providers[provider.value];
  byId('router-options').hidden = provider.value !== 'openrouter';
  byId('ask-cost').checked = true;
  byId('router-rate').value = 'economy';
  byId('custom-endpoint').hidden = provider.value !== 'custom';
  byId('key-mode').textContent = config.optionalKey ? '· optional' : '· required for AI';
  ui.model.value = config.model || '';
  endPrivateSession();
}

async function checkProvider(list) {
  const revision = ++connectionRevision;
  refresh.disabled = testButton.disabled = true;
  connectionStatus(list ? 'Requesting model list…' : 'Waiting for a reply…');
  try {
    const result = await requestAiModule(list ? '/api/models' : '/api/test', {});
    if (revision !== connectionRevision) return;
    if (list) {
      modelList.replaceChildren(...result.models.map(id => new Option(id, id)));
      connectionStatus(result.models.length + ' models listed. Choose a text model in the Model field.');
      ui.model.focus();
    } else {
      connectionStatus('Connected · ' + providers[provider.value].name + ' / ' + ui.model.value.trim());
    }
  } catch (error) {
    if (revision === connectionRevision) connectionStatus(error.message, true);
  } finally {
    if (revision === connectionRevision) refresh.disabled = testButton.disabled = false;
  }
}

for (const [id, item] of Object.entries(providers)) provider.add(new Option(item.name, id));
changeDestination();
provider.addEventListener('change', changeDestination);
endpoint.addEventListener('input', changeDestination);
ui.apiKey.addEventListener('input', () => endPrivateSession({ keyEdited: true }));
ui.model.addEventListener('input', invalidateConnection);
refresh.addEventListener('click', () => checkProvider(true));
testButton.addEventListener('click', () => checkProvider(false));
function openSettings() {
  byId('ai-options').open = true;
  activateWorkspace('beat-workspace');
  (needsKey() ? ui.apiKey : !ui.model.value.trim() ? ui.model : provider).focus();
}
byId('ai-settings').addEventListener('click', openSettings);
document.querySelectorAll('.workspace-heading .workspace-icon').forEach(icon => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'small-action-button';
  button.textContent = 'AI settings';
  button.onclick = openSettings;
  icon.replaceWith(button);
});

function selectedRequest() {
  return {
    bpm: Number(ui.bpm.value),
    key: ui.key.value,
    scale: ui.scale.value,
    bars: Number(ui.bars.value),
    swing: Number(ui.swing.value),
    trackTypes: selectedTrackTypes(),
    prompt: ui.prompt.value.trim()
  };
}

function createOfflineSketch(reroll = false) {
  const request = selectedRequest();
  if (request.trackTypes.length === 0) {
    byId('beat-tuning').open = true;
    setStatus('Select at least one track to create.', 'error');
    return;
  }
  request.genre = byId('genre').value;
  if (request.genre === 'auto' && /jungle/i.test(request.prompt) && request.bpm === 120 && !tempoEdited && !(host && byId('host-sync').checked)) {
    request.bpm = 165;
    ui.bpm.value = 165;
  }
  if (activeBreak && request.trackTypes.includes('drums') && request.bars < activeBreak.bars) {
    byId('beat-tuning').open = true;
    return setStatus('Choose a pattern at least as long as your synced break.', 'error');
  }
  request.seed = reroll ? '' : byId('seed').value;
  try {
    const previous = project;
    project = makeOfflineSketch(request, project, [...locks]);
    if (reroll && previous) for (const track of project.tracks) {
      const sound = previous.tracks.find(t=>t.role===track.role)?.sound;
      if (sound) track.sound = sound;
    }
    if (activeBreak && !locks.size && request.trackTypes.includes('drums')) followBreak(project, activeBreak);
  } catch (error) {
    setStatus(error.message, 'error');
    return;
  }
  byId('seed').value = project.seed;
  renderProject(project);
  if (matchMedia('(max-width: 860px)').matches) ui.title.scrollIntoView({ block: 'center' });
  const noteCount = project.tracks.reduce((sum, track) => sum + track.notes.length, 0);
  setStatus(`Beat ready · ${noteCount} notes. Press Preview to listen or pick a track to edit.`, 'ready');
}

async function generateArrangement() {
  const request = selectedRequest();
  if (byId('genre').value !== 'auto' && !request.prompt) request.prompt = styles[byId('genre').value].name + ' beat';
  if (needsKey() || !ui.model.value.trim()) {
    openSettings();
    setStatus('Choose a model and add your API key if required. Make a beat works offline.', 'error');
    return;
  }
  if (!request.prompt) {
    byId('beat-tuning').open = true;
    ui.prompt.focus();
    setStatus('Describe the sound you want first.', 'error');
    return;
  }
  if (request.trackTypes.length === 0) {
    byId('beat-tuning').open = true;
    setStatus('Select at least one track to create.', 'error');
    return;
  }

  ui.generate.disabled = true;
  ui.generate.querySelector('span:nth-child(2)').textContent = 'Building your arrangement…';
  setStatus('Writing parts, checking the groove, and arranging your MIDI…', 'loading');

  try {
    const result = await requestAiModule('/api/generate', request);
    locks.clear();
    project = result.arrangement;
    if (Object.hasOwn(styles,byId("genre").value)) project.genre=byId("genre").value;
    activeBreak = null;
    renderProject(project);
    const count = project.tracks.reduce((sum, track) => sum + track.notes.length, 0);
    setStatus(`Ready · ${count} notes across ${project.tracks.length} tracks. Export MIDI or preview it.`, 'ready');
  } catch (error) {
    setStatus(error.message || 'Could not generate the arrangement. Try again.', 'error');
  } finally {
    ui.generate.disabled = false;
    ui.generate.querySelector('span:nth-child(2)').textContent = 'Generate with AI';
  }
}

function setCoachStatus(message, kind = 'ready') {
  ui.coachStatus.textContent = message;
  ui.coachStatus.className = `coach-status${kind === 'error' ? ' error' : ''}${kind === 'loading' ? ' loading' : ''}`;
}

function addTextElement(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

function renderCoach(value) {
  recommendation = value;
  ui.coachResult.replaceChildren();
  ui.coachResult.hidden = false;

  const tempoCard = document.createElement('div');
  tempoCard.className = 'tempo-recommendation';
  const tempoMain = document.createElement('div');
  tempoMain.className = 'tempo-main';
  addTextElement(tempoMain, 'span', 'tempo-number', String(value.recommendedBpm));
  addTextElement(tempoMain, 'span', 'tempo-unit', 'BPM');
  tempoCard.append(tempoMain);
  const tempoCopy = document.createElement('div');
  tempoCopy.className = 'tempo-copy';
  addTextElement(tempoCopy, 'span', 'recommendation-source', `${value.source} recommendation`);
  addTextElement(tempoCopy, 'strong', '', value.feel);
  addTextElement(tempoCopy, 'span', '', `Try ${value.bpmMin}–${value.bpmMax} BPM · ${value.suggestedSwing}% swing`);
  tempoCard.append(tempoCopy);
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.className = 'small-action-button';
  apply.textContent = 'Use BPM + swing';
  apply.addEventListener('click', applyRecommendedTempo);
  tempoCard.append(apply);
  ui.coachResult.append(tempoCard);

  if (value.reason) addTextElement(ui.coachResult, 'p', 'coach-reason', value.reason);
  const chainsHeading = document.createElement('div');
  chainsHeading.className = 'chain-heading';
  addTextElement(chainsHeading, 'h3', '', 'Suggested FL Studio chains');
  addTextElement(chainsHeading, 'span', '', `${value.chains.length} track${value.chains.length === 1 ? '' : 's'}`);
  ui.coachResult.append(chainsHeading);

  const chainList = document.createElement('div');
  chainList.className = 'chain-list';
  for (const chain of value.chains) {
    const card = document.createElement('article');
    card.className = 'chain-card';
    const heading = document.createElement('div');
    heading.className = 'chain-card-heading';
    addTextElement(heading, 'strong', '', chain.trackName || roleLabels[chain.role] || chain.role);
    addTextElement(heading, 'span', 'chain-role', roleLabels[chain.role] || chain.role);
    card.append(heading);
    const items = document.createElement('ol');
    items.className = 'plugin-list';
    for (const plugin of chain.plugins) {
      const item = document.createElement('li');
      const pluginHeader = document.createElement('div');
      pluginHeader.className = 'plugin-heading';
      addTextElement(pluginHeader, 'strong', '', plugin.name);
      addTextElement(pluginHeader, 'span', 'plugin-kind', plugin.kind);
      item.append(pluginHeader);
      if (plugin.purpose) addTextElement(item, 'p', 'plugin-purpose', plugin.purpose);
      if (plugin.startingSettings) addTextElement(item, 'p', 'plugin-settings', `Starting point: ${plugin.startingSettings}`);
      items.append(item);
    }
    card.append(items);
    chainList.append(card);
  }
  ui.coachResult.append(chainList);
  ui.exportRecipes.disabled = false;
}

function offlineRecommendation(request) {
  const style = request.prompt.toLowerCase();
  let recommendedBpm = request.bpm;
  let bpmMin = Math.max(40, recommendedBpm - 4);
  let bpmMax = Math.min(240, recommendedBpm + 4);
  let feel = 'Balanced groove';
  let suggestedSwing = request.swing;
  let reason = 'No clear genre cue was found, so this keeps close to your current tempo. Try the range and choose the pocket that feels best.';

  const styles = [
    { match: /drum.?and.?bass|\bdnb\b|jungle/, bpm: 174, min: 170, max: 178, feel: 'Fast, rolling breakbeat', swing: 0, reason: 'Drum and bass and jungle often sit in a fast tempo range; this gives breaks room to roll without feeling rushed.' },
    { match: /dubstep|half.?time/, bpm: 140, min: 136, max: 145, feel: 'Heavy half-time pocket', swing: 0, reason: 'A tempo near 140 BPM supports a half-time drum feel; you can also hear the pulse as about 70 BPM.' },
    { match: /house|four.?on.?the.?floor/, bpm: 124, min: 120, max: 128, feel: 'Steady dance-floor pulse', swing: 2, reason: 'A tempo in the low-to-mid 120s gives a familiar house pulse and space for bass and percussion.' },
    { match: /techno|industrial/, bpm: 132, min: 125, max: 140, feel: 'Driving club groove', swing: 0, reason: 'This range gives a driving techno pulse while leaving room to push or relax the energy.' },
    { match: /trap|hip.?hop|boom.?bap|rap/, bpm: 84, min: 72, max: 96, feel: 'Laid-back head-nod groove', swing: 12, reason: 'A slower pulse with a little swing leaves room for syncopated drums and a relaxed bass pocket.' },
    { match: /lo.?fi|chill|ambient|sleepy|relax/, bpm: 78, min: 65, max: 90, feel: 'Slow and spacious', swing: 8, reason: 'A relaxed tempo gives soft drums, sustained notes, and ambience space to breathe.' },
    { match: /pop|dance.?pop/, bpm: 112, min: 100, max: 125, feel: 'Upbeat and accessible', swing: 2, reason: 'This mid-tempo range can feel energetic while keeping room for a clear melody and vocal phrasing.' },
    { match: /rock|indie/, bpm: 110, min: 95, max: 130, feel: 'Live-band momentum', swing: 0, reason: 'This range supports a steady band feel and leaves room to shape energy with the drums.' }
  ];
  const match = styles.find(candidate => candidate.match.test(style));
  if (match) ({ recommendedBpm, bpmMin, bpmMax, feel, suggestedSwing, reason } = {
    recommendedBpm: match.bpm, bpmMin: match.min, bpmMax: match.max, feel: match.feel, suggestedSwing: match.swing, reason: match.reason
  });
  if (/very fast|high energy|energetic|upbeat/.test(style)) recommendedBpm = Math.min(bpmMax, recommendedBpm + 4);
  if (/very slow|laid.?back|dreamy|sleepy/.test(style)) recommendedBpm = Math.max(bpmMin, recommendedBpm - 4);

  const definitions = {
    melody: [
      ['FLEX', 'instrument', 'Choose a preset that matches the mood; keep the part in a comfortable register.', 'Start with a soft keys, pluck, or lead preset; adjust preset brightness to sit behind the drums.'],
      ['Fruity Parametric EQ 2', 'effect', 'Make room for bass and reduce unnecessary low end.', 'Use a gentle high-pass around 100–180 Hz; adjust by ear so the melody stays full.'],
      ['Fruity Reeverb 2', 'effect', 'Add depth and a sense of space.', 'Start with a short-to-medium decay and low wet level; keep the dry signal clear.'],
      ['Fruity Delay 3', 'effect', 'Add rhythmic echoes to selected notes.', 'Try a quiet 1/4 or dotted 1/8 echo with low feedback; turn it down if words or notes blur.']
    ],
    chords: [
      ['FLEX', 'instrument', 'Choose a keys or pad sound to carry the harmony.', 'Try a warm keyboard or soft pad preset; reduce release if the chords overlap too much.'],
      ['Fruity Parametric EQ 2', 'effect', 'Clear low frequencies that compete with the bass.', 'Start a gentle high-pass around 80–150 Hz; keep the chord body intact.'],
      ['Fruity Reeverb 2', 'effect', 'Place the chords behind the lead.', 'Use a moderate decay and subtle wet level; compare against bypass.']
    ],
    bass: [
      ['3x Osc', 'instrument', 'Create a simple, editable bass tone.', 'Start with one sine or triangle oscillator; keep notes in a comfortable octave and check on small speakers.'],
      ['Fruity Parametric EQ 2', 'effect', 'Remove rumble and keep the bass focused.', 'Trim only unwanted sub-rumble below roughly 25–35 Hz; avoid cutting the fundamental.'],
      ['Fruity Soft Clipper', 'effect', 'Catch sharp peaks and add gentle density.', 'Use a light touch; compare at matched loudness and avoid audible distortion.']
    ],
    drums: [
      ['FPC', 'instrument', 'Load a drum kit and map kick, snare, and hats to pads.', 'Choose samples that already fit the mood; balance kick and snare before adding effects.'],
      ['Fruity Parametric EQ 2', 'effect', 'Tidy harsh or muddy parts of the drum bus.', 'Make small cuts only where a sample sounds crowded; keep the kick and snare punchy.'],
      ['Fruity Soft Clipper', 'effect', 'Tame drum peaks for a denser feel.', 'Start subtle on the drum bus and back off if transients lose their punch.']
    ],
    arp: [
      ['FLEX', 'instrument', 'Choose a short pluck or bell-like sound for the repeating notes.', 'Pick a preset with a quick attack; lower release if notes run together.'],
      ['Fruity Parametric EQ 2', 'effect', 'Keep the repeating part clear of low-end parts.', 'Use a gentle high-pass around 120–200 Hz if the sound permits.'],
      ['Fruity Delay 3', 'effect', 'Add movement between repeated notes.', 'Try a quiet 1/8 or dotted 1/8 echo with restrained feedback.']
    ],
    pad: [
      ['FLEX', 'instrument', 'Choose a sustained, soft texture for background harmony.', 'Use a slow attack and long release preset; lower volume so it supports rather than masks the lead.'],
      ['Fruity Parametric EQ 2', 'effect', 'Keep the pad from clouding the bass and kick.', 'Try a gentle high-pass around 120–200 Hz and adjust by ear.'],
      ['Fruity Reeverb 2', 'effect', 'Place the pad farther back in the mix.', 'Use a longer decay than the lead with a restrained wet level.']
    ]
  };
  const chains = request.trackTypes.map(role => ({
    role,
    trackName: roleLabels[role] || role,
    plugins: (definitions[role] || []).map(([name, kind, purpose, startingSettings]) => ({ name, kind, purpose, startingSettings }))
  }));
  return {
    recommendedBpm: Math.min(240, Math.max(40, recommendedBpm)),
    bpmMin,
    bpmMax,
    feel,
    reason,
    suggestedSwing,
    chains,
    source: 'Offline',
    key: request.key,
    scale: request.scale,
    prompt: request.prompt
  };
}

async function generateAiRecommendation() {
  const request = selectedRequest();
  if (needsKey()) {
    openSettings();
    setCoachStatus('Add your provider API key for AI advice, or use the offline recommendation.', 'error');
    return;
  }
  if (!request.prompt) {
    byId('beat-tuning').open = true;
    ui.prompt.focus();
    setCoachStatus('Describe the sound or genre first so the coach can choose a useful tempo and chain.', 'error');
    return;
  }
  if (!request.trackTypes.length) {
    setCoachStatus('Select at least one track to build a plug-in chain for.', 'error');
    return;
  }
  ui.aiCoach.disabled = true;
  ui.aiCoach.querySelector('span:nth-child(2)').textContent = 'Finding your groove…';
  setCoachStatus('Considering the style, tempo, and selected tracks…', 'loading');
  try {
    const result = await requestAiModule('/api/coach', request);
    renderCoach(result.recommendation);
    setCoachStatus('Recommendation ready. Apply the tempo or export the plug-in recipe JSON.', 'ready');
  } catch (error) {
    setCoachStatus(error.message || 'Could not make a recommendation. Try again.', 'error');
  } finally {
    ui.aiCoach.disabled = false;
    ui.aiCoach.querySelector('span:nth-child(2)').textContent = 'AI recommend BPM + chains';
  }
}

function generateOfflineRecommendation() {
  const request = selectedRequest();
  if (!request.trackTypes.length) {
    setCoachStatus('Select at least one track to build a plug-in chain for.', 'error');
    return;
  }
  renderCoach(offlineRecommendation(request));
  setCoachStatus('Offline BPM and FL Studio chain recommendations are ready. No API request was made.', 'ready');
}

function applyRecommendedTempo() {
  if (!recommendation) return;
  ui.bpm.value = String(recommendation.recommendedBpm);
  ui.swing.value = String(recommendation.suggestedSwing);
  byId('swing-value').textContent = `${recommendation.suggestedSwing}%`;
  if (project) {
    project.bpm = recommendation.recommendedBpm;
    project.swing = recommendation.suggestedSwing;
    renderProject(project);
  }
  setCoachStatus(`Applied ${recommendation.recommendedBpm} BPM and ${recommendation.suggestedSwing}% swing.`, 'ready');
}

function exportPluginRecipes() {
  if (!recommendation) return;
  const safeName = (recommendation.prompt || 'music-idea').replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'music-idea';
  const recipe = {
    app: 'Beat Buddy',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    note: 'This file contains recommendations and starting settings. It is not a compiled or installable VST plug-in.',
    recommendation
  };
  downloadBlob(new Blob([JSON.stringify(recipe, null, 2)], { type: 'application/json' }), `${safeName}.beatbuddy-recipes.json`);
  setCoachStatus('Plug-in recipe JSON exported. Use the notes to set up the chain in FL Studio.', 'ready');
}

function setModuleStatus(element, message, kind = 'ready') {
  element.textContent = message;
  element.className = `module-status${kind === 'error' ? ' error' : ''}${kind === 'loading' ? ' loading' : ''}`;
}

async function studioPost(path, payload) {
  const revision = privacyRevision;
  const response = await fetch(path, {
    method: 'POST',
    mode: 'same-origin', credentials: 'omit', redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-Beat-Buddy-Session': document.querySelector('meta[name="studio-session"]')?.content || ''
    },
    signal: privacyScope.signal,
    body: JSON.stringify(payload),
    cache: 'no-store'
  });
  const result = await response.json().catch(() => ({}));
  if (revision !== privacyRevision) throw new Error('AI settings changed. Please try again.');
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}

const dailySelect = byId('usage-limit');
const dailyText = byId('usage-count');
const meter = byId('usage-meter');
for (const n of dailyLimits) dailySelect.add(new Option(n ? n + ' requests' : 'Pause all API requests', n));
let busySending = false;
let usageRevision = 0;
async function usage(change = {}) {
  const revision = ++usageRevision;
  try {
    const data = await studioPost('/api/budget', change);
    if (!dailyLimits.includes(data.limit) || !Number.isInteger(data.used)) throw new Error('Cannot read AI usage.');
    if (revision === usageRevision) {
      dailySelect.value = data.limit;
      dailySelect.disabled = false;
      meter.max = Math.max(1, data.limit);
      meter.value = Math.min(meter.max, data.used);
      dailyText.textContent = data.limit ? data.used + ' used · ' + Math.max(0, data.limit - data.used) + ' left today' : 'Paused · ' + data.used + ' already used today';
    }
    return data;
  } catch (error) {
    if (revision === usageRevision) dailyText.textContent = error.message;
    throw error;
  }
}
function refreshUsage() { return usage().catch(() => {}); }
byId('ai-options').addEventListener('toggle', () => { if (byId('ai-options').open) refreshUsage(); });
dailySelect.onchange = async () => {
  const limit = Number(dailySelect.value);
  dailySelect.disabled = true;
  try {
    const previous = await usage();
    if (limit > previous.limit && !confirm('Raise the daily limit from ' + previous.limit + ' to ' + limit + ' for all Beat Buddy instances on this computer? Provider charges may apply.')) return;
    dailySelect.disabled = true;
    await usage({ limit });
  } catch (error) { dailyText.textContent = error.message; }
  finally { dailySelect.disabled = false; }
};
byId('ask-cost').onchange = e => {
  if (!e.target.checked && !confirm('Skip send confirmations in this window? Your daily request limit will still apply.')) e.target.checked = true;
};
ui.apiKey.addEventListener('input', () => { byId('ask-cost').checked = true; });
ui.model.addEventListener('input', () => { byId('ask-cost').checked = true; });
byId('router-rate').onchange = () => { byId('ask-cost').checked = true; };

async function requestAiModule(path, payload) {
  if (needsKey()) throw new Error('Add your provider API key in Beat Lab to use this AI tool.');
  if (path !== '/api/models' && !ui.model.value.trim()) throw new Error('Choose a model in AI settings first.');
  if (busySending) throw new Error('Wait for your current provider request to finish.');
  busySending = true;
  let sent = false;
  try {
    const plan = requestPlan(path.slice(5), payload);
    const { used, limit } = await usage();
    if (!limit || used >= limit) throw new Error('AI requests paused or daily limit reached. Check AI settings or use an offline tool.');
    const settings = aiSettings();
    const destination = providers[settings.provider].name + (settings.baseUrl ? ' · ' + settings.baseUrl : '');
    const lines = [plan.label + ' via ' + destination + '?',
      plan.tokens ? settings.model + ' · up to ' + plan.tokens + ' output tokens requested' : 'One model list request. No text generation.',
      (limit-used) + ' of ' + limit + ' requests left today. Failed sends count too.'];
    if (settings.routerRate && plan.tokens) lines.push(byId('router-rate').selectedOptions[0].text);
    lines.push('Provider fees can include input and other charges. Send once?');
    if (byId('ask-cost').checked && !confirm(lines.join('\\n\\n'))) throw new Error('Cancelled. No provider request sent.');
    sent = true;
    return await studioPost(path, { ...payload, ...settings });
  } finally {
    busySending = false;
    if (sent) refreshUsage();
  }
}

function appendChatMessage(role, content) {
  const row = document.createElement('article');
  row.className = 'chat-message-row ' + (role === 'user' ? 'from-user' : 'from-bot');
  if (role !== 'user') {
    const mark = document.createElement('span');
    mark.className = 'chat-bot-mark';
    mark.textContent = '✹';
    row.append(mark);
  }
  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';
  const speaker = document.createElement('span');
  speaker.className = 'chat-speaker';
  speaker.textContent = role === 'user' ? 'YOU' : 'Beat Buddy PRODUCER';
  const text = document.createElement('p');
  text.textContent = content;
  bubble.append(speaker, text);
  row.append(bubble);
  ui.chatMessages.append(row);
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
  return row;
}

function resetProducerChat(focus = true) {
  chatRevision++;
  chatMessages = [];
  ui.chatMessages.replaceChildren();
  appendChatMessage('assistant', 'New session. What are you making today? Tell me the mood, sound, or problem and we’ll shape a direction together.');
  setModuleStatus(ui.chatStatus, 'New chat ready. Messages go to the selected provider.');
  if (focus) {
    setComposer('');
    ui.chatInput.focus();
  }
}

function setComposer(text) {
  ui.chatInput.value = text;
  ui.chatInput.dispatchEvent(new Event('input'));
}

async function sendProducerMessage(message = ui.chatInput.value) {
  const content = String(message).trim();
  if (ui.chatSend.disabled) return;
  if (!content) {
    setModuleStatus(ui.chatStatus, 'Type a message or choose a quick start.', 'error');
    ui.chatInput.focus();
    return;
  }
  if (needsKey()) {
    setModuleStatus(ui.chatStatus, 'Add your API key in Beat Lab first. Your message was not sent.', 'error');
    return;
  }
  if (!ui.model.value.trim()) {
    setModuleStatus(ui.chatStatus, 'Choose a model in AI settings. Your message is still here.', 'error');
    return;
  }
  const revision = chatRevision;
  const pending = { role: 'user', content };
  const row = appendChatMessage('user', content);
  setComposer('');
  ui.chatSend.disabled = true;
  ui.chatClear.disabled = true;
  setModuleStatus(ui.chatStatus, 'Beat Buddy is thinking…', 'loading');
  try {
    const result = await requestAiModule('/api/chat', {
      messages: [...chatMessages.slice(-4), pending],
      context: {
        bpm: Number(ui.bpm.value),
        key: ui.key.value,
        scale: ui.scale.value
      }
    });
    if (revision !== chatRevision) return;
    const reply = String(result.reply || '').trim();
    if (!reply) throw new Error('The producer bot returned an empty reply. Try again.');
    chatMessages.push(pending, { role: 'assistant', content: reply });
    chatMessages = chatMessages.slice(-12);
    appendChatMessage('assistant', reply);
    setModuleStatus(ui.chatStatus, 'Reply ready. Ask a follow-up or start a new chat.');
  } catch (error) {
    if (revision !== chatRevision) return;
    if (!ui.chatInput.value) {
      row.remove();
      setComposer(content);
    } else {
      const restore = document.createElement('button');
      restore.className = 'small-action-button';
      restore.textContent = 'Failed · Restore message';
      restore.onclick = () => {
        if (ui.chatInput.value) return setModuleStatus(ui.chatStatus, 'Clear or send your current draft first.', 'error');
        setComposer(content);
        row.remove();
        ui.chatInput.focus();
      };
      row.querySelector('.chat-bubble').append(restore);
    }
    setModuleStatus(ui.chatStatus, error.message || 'The producer bot could not respond.', 'error');
  } finally {
    ui.chatSend.disabled = false;
    ui.chatClear.disabled = false;
    if (revision === chatRevision && !byId('chat-workspace').hidden) ui.chatInput.focus();
  }
}

function activateWorkspace(id) {
  concealKey();
  document.querySelectorAll('.tool-tab').forEach(button => {
    button.classList.toggle('active', button.dataset.workspace === id);
    button.setAttribute('aria-pressed', String(button.dataset.workspace === id));
  });
  document.querySelectorAll('.workspace-panel').forEach(panel => {
    const active = panel.id === id;
    panel.hidden = !active;
    panel.classList.toggle('active', active);
  });
}

function renderIdeas(ideas, prompt) {
  if (!ideas?.length) throw new Error('No directions came back. Try another prompt.');
  ui.ideasOutput.className = 'module-output ideas-grid';
  ui.ideasOutput.replaceChildren();
  ideas.forEach((idea, index) => {
    const card = document.createElement('article');
    card.className = 'idea-card';
    addTextElement(card, 'span', 'idea-index', `SIGNAL 0${index + 1}`);
    addTextElement(card, 'h3', '', idea.title);
    addTextElement(card, 'span', 'idea-style', `${idea.style} · ${idea.bpm} BPM · ${idea.key}`);
    addTextElement(card, 'p', '', idea.groove);
    if (idea.soundPalette?.length) addTextElement(card, 'div', 'idea-palette', idea.soundPalette.join('  /  '));
    if (idea.lyricSeed) addTextElement(card, 'p', 'idea-lyric-seed', `LYRIC SEED // ${idea.lyricSeed}`);
    if (idea.arrangement) addTextElement(card, 'p', 'idea-arrangement', idea.arrangement);
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'small-action-button';
    use.textContent = 'Load settings in Beat Lab ↗';
    use.addEventListener('click', () => {
      const styleText = `${idea.style}, ${idea.groove}. Sounds: ${(idea.soundPalette || []).join(', ')}.`;
      ui.prompt.value = `${prompt} ${styleText}`.trim().slice(0, ui.prompt.maxLength);
      ui.promptCount.textContent = `${ui.prompt.value.length} / 2000`;
      ui.bpm.value = String(idea.bpm);
      const { key, scale } = ideaKey(idea.key);
      if (key) ui.key.value = key;
      if (scale) ui.scale.value = scale;
      activateWorkspace('beat-workspace');
      byId('beat-tuning').open = true;
      byId('genre').value = 'auto';
      ui.prompt.focus();
      setStatus(`${idea.title} loaded at ${idea.bpm} BPM. Check the key and scale, then generate a beat.`, 'ready');
    });
    card.append(use);
    if (idea.lyricSeed) {
      const lyrics = document.createElement('button');
      lyrics.className = 'small-action-button';
      lyrics.textContent = 'Use seed in Lyrics Lab ↗';
      lyrics.onclick = () => {
        const theme = [ui.lyricsTheme.value.trim(), idea.lyricSeed].filter(Boolean).join('\n');
        activateWorkspace('lyrics-workspace');
        ui.lyricsTheme.focus();
        if (theme.length > ui.lyricsTheme.maxLength) return setModuleStatus(ui.lyricsStatus, 'Shorten the theme to make room for this seed.', 'error');
        ui.lyricsTheme.value = theme;
        setModuleStatus(ui.lyricsStatus, 'Seed added to your theme. Edit it before generating.');
      };
      card.append(lyrics);
    }
    ui.ideasOutput.append(card);
  });
}

async function generateIdeaDirections() {
  const buttons = [byId('generate-ideas'), byId('offline-ideas')];
  if (buttons[0].disabled) return;
  const prompt = ui.ideaPrompt.value.trim();
  if (!prompt) {
    setModuleStatus(ui.ideasStatus, 'Add a mood, scene, or story first.', 'error');
    ui.ideaPrompt.focus();
    return;
  }
  buttons.forEach(button => { button.disabled = true; });
  setModuleStatus(ui.ideasStatus, 'Tuning three new creative directions…', 'loading');
  try {
    const result = await requestAiModule('/api/ideas', { prompt, energy: ui.ideaEnergy.value, vocal: ui.ideaVocal.value });
    renderIdeas(result.ideas, prompt);
    setModuleStatus(ui.ideasStatus, 'Ideas ready. Load settings in Beat Lab or use a lyric seed.');
  } catch (error) {
    setModuleStatus(ui.ideasStatus, error.message || 'The idea engine could not respond.', 'error');
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

function generateOfflineIdeas() {
  const prompt = ui.ideaPrompt.value.trim() || 'A new sound after midnight';
  const tempoHint = /drum.?and.?bass|\bdnb\b|jungle/i.test(prompt) ? 174
    : /house/i.test(prompt) ? 124
      : /techno/i.test(prompt) ? 132
        : /trap|hip.?hop|rap/i.test(prompt) ? 84
          : /chill|lo.?fi|ambient/i.test(prompt) ? 78
            : Number(ui.bpm.value) || 110;
  const style = /drum.?and.?bass|\bdnb\b|jungle/i.test(prompt) ? 'Drum & bass'
    : /house/i.test(prompt) ? 'Deep house'
      : /techno/i.test(prompt) ? 'Melodic techno'
        : /trap|hip.?hop|rap/i.test(prompt) ? 'Alt hip-hop'
          : /chill|lo.?fi|ambient/i.test(prompt) ? 'Lo-fi / ambient'
            : 'Cinematic pop';
  const ideas = [
    { title: 'Neon Afterhours', style, bpm: tempoHint, key: 'A minor', groove: `Start sparse, then let the drums answer the main motif.`, soundPalette: ['soft keys', 'deep bass', 'dry drums'], lyricSeed: 'The city is loud, but one thought cuts through.', arrangement: '8-bar intro → hook → verse with fewer layers → bigger final hook.' },
    { title: 'Broken Signal', style: 'Left-field electronic', bpm: Math.max(40, tempoHint - 6), key: 'D minor', groove: 'Use a syncopated kick and a repeated two-note motif; leave a beat of silence before the hook.', soundPalette: ['detuned pluck', 'filtered noise', 'round sub'], lyricSeed: 'A message arrives after you stop waiting.', arrangement: 'Intro texture → beat drop → stripped bridge → full return.' },
    { title: 'Last Train Home', style: 'Atmospheric R&B', bpm: Math.min(240, tempoHint + 4), key: 'F major', groove: 'Half-time drums, warm chords, and a melody that rises on the last line.', soundPalette: ['warm pad', 'rim click', 'vocal chop'], lyricSeed: 'You know the route by heart, but tonight feels different.', arrangement: 'Hook first → short verse → hook variation → quiet outro.' }
  ];
  renderIdeas(ideas.map(idea => shapeIdea(idea, ui.ideaEnergy.value, ui.ideaVocal.value)), prompt);
  setModuleStatus(ui.ideasStatus, 'Offline ideas ready. No API request was made.');
}

function renderLesson(lesson) {
  ui.lessonOutput.className = 'module-output lesson-card';
  ui.lessonOutput.replaceChildren();
  addTextElement(ui.lessonOutput, 'span', 'idea-index', 'FIELD GUIDE // STUDIO SKILL');
  addTextElement(ui.lessonOutput, 'h3', '', lesson.title);
  addTextElement(ui.lessonOutput, 'strong', 'lesson-concept', lesson.concept);
  addTextElement(ui.lessonOutput, 'p', 'lesson-explanation', lesson.explanation);
  if (lesson.steps?.length) {
    addTextElement(ui.lessonOutput, 'h4', 'lesson-subtitle', 'TRY IT IN YOUR SESSION');
    const list = document.createElement('ol');
    list.className = 'lesson-steps';
    lesson.steps.forEach(step => addTextElement(list, 'li', '', step));
    ui.lessonOutput.append(list);
  }
  if (lesson.exercise) {
    const exercise = document.createElement('div');
    exercise.className = 'lesson-exercise';
    addTextElement(exercise, 'strong', '', 'PRACTICE');
    addTextElement(exercise, 'p', '', lesson.exercise);
    ui.lessonOutput.append(exercise);
  }
  if (lesson.selfCheck) {
    const details = document.createElement('details');
    details.className = 'lesson-check';
    addTextElement(details, 'summary', '', `SELF-CHECK // ${lesson.selfCheck}`);
    addTextElement(details, 'p', '', lesson.answer || 'Review the lesson and listen to your result.');
    ui.lessonOutput.append(details);
  }
}

const quickLessons = {
  'BPM and groove': {
    concept: 'BPM measures beats per minute. Groove is how those beats feel against the grid.',
    explanation: 'A faster number does not always mean a faster-feeling beat. At 140 BPM, a snare on beats 3 and 7 can feel half-time, like a 70 BPM pulse. Swing delays some offbeat notes to create a looser pocket.',
    steps: ['Set the project tempo to 90 BPM.', 'Place a kick on beats 1 and 3 and a snare on 2 and 4.', 'Duplicate the pattern at 180 BPM and move the snare to every third beat.', 'Compare the energy, then add a little swing to the hats.'],
    exercise: 'Make two 4-bar drum loops at half-time and double-time. Keep the snare placement feeling steady.',
    selfCheck: 'What changes when the tempo doubles but the backbeat spaces out?', answer: 'The grid is faster, but a wider snare spacing can keep the perceived pulse slow and heavy.'
  },
  'Building a beat': {
    concept: 'A beat is a conversation between the kick, backbeat, and timekeeping parts.',
    explanation: 'Start with fewer sounds. The kick gives weight, the snare or clap marks the backbeat, and hats help the listener feel subdivisions. Small variations keep a loop alive.',
    steps: ['Choose one kick and one snare that fit together.', 'Place the snare on beats 2 and 4.', 'Add a kick pattern with space around the snare.', 'Add quiet hats, then vary one hat every 2 or 4 bars.'],
    exercise: 'Make a 2-bar pattern using only kick, snare, and closed hat. Mute one part at a time to hear its job.',
    selfCheck: 'Why start with only a few drum sounds?', answer: 'It makes each part’s role clear and leaves room for the bass and melody.'
  },
  'Scales and keys': {
    concept: 'A key is a home note. A scale is a set of notes that tends to sound related to that home.',
    explanation: 'A minor scale often feels darker; a major scale often feels brighter. The mood is not fixed, but choosing one scale gives your melody a focused set of notes.',
    steps: ['Choose a key and scale in the piano roll.', 'Play the root note as a long note.', 'Try a short melody using only scale notes.', 'End a phrase on the root and notice the sense of arrival.'],
    exercise: 'Write a 4-note melody in one scale. Change only the rhythm, then compare how the same notes can feel different.',
    selfCheck: 'What does the root note do?', answer: 'It acts like a musical home base that helps the other notes feel connected.'
  },
  'Chords and progressions': {
    concept: 'A chord combines notes. A progression is a sequence of chords that creates movement.',
    explanation: 'Triads use a root, third, and fifth. Change one chord at a time and listen for tension and release. A repeated progression can support many different melodies.',
    steps: ['Choose a scale and build a triad on its first note.', 'Move the same shape to another scale note.', 'Play each chord for one bar.', 'Hum or play a simple melody above the progression.'],
    exercise: 'Create a 4-chord loop. Keep the last chord slightly unresolved, then try changing it to make the loop feel complete.',
    selfCheck: 'Why can the same chords support different songs?', answer: 'Rhythm, melody, sound choice, and arrangement change the character around the harmony.'
  },
  'Bass lines': {
    concept: 'A bass line connects harmony and rhythm, often reinforcing the kick.',
    explanation: 'Start with chord roots and a clear rhythm. Leave space where the kick needs impact. Passing notes can connect roots, but the main notes should make the harmony easy to hear.',
    steps: ['Copy the chord roots into a bass track one octave lower.', 'Match a few notes to the kick pattern.', 'Leave a gap before an important kick.', 'Add one passing note between roots and listen at low volume.'],
    exercise: 'Make a bass line from only chord roots. Then add one rhythmic variation per 2 bars.',
    selfCheck: 'Why should the bass and kick be checked together?', answer: 'They share the low end and can either reinforce one another or compete for space.'
  },
  'Song arrangement': {
    concept: 'Arrangement controls when sounds enter, leave, and change.',
    explanation: 'A good arrangement balances familiarity and surprise. Repeating a hook gives the listener an anchor; removing or adding layers gives each section a reason to exist.',
    steps: ['Mark 4- or 8-bar sections on the timeline.', 'Choose one main hook and let it return.', 'Remove drums or bass in one section to create contrast.', 'Add a transition before the biggest return.'],
    exercise: 'Turn one 8-bar loop into a 32-bar sketch by changing only which tracks are active in each section.',
    selfCheck: 'What makes a new section feel different?', answer: 'A change in layers, energy, rhythm, register, or harmony can signal a new section.'
  },
  'Mixing basics': {
    concept: 'A mix balances sounds so the important parts are clear together.',
    explanation: 'Start with volume. A sound that is too loud can seem better only because it is louder. Make room with careful level choices and small EQ moves, then check on more than one listening system.',
    steps: ['Turn every track down and build the balance from the kick or main instrument.', 'Lower any sound that masks the lead.', 'Use EQ only to solve a problem you can hear.', 'Compare the mix quietly and take short breaks.'],
    exercise: 'Mute one track and bring it back slowly. Stop where it adds value without taking over.',
    selfCheck: 'Why compare at matched loudness?', answer: 'It helps you judge tone and clarity instead of choosing the louder version by default.'
  }
};

async function generateAiLesson() {
  const buttons = [byId('generate-lesson'), byId('offline-lesson')];
  if (buttons[0].disabled) return;
  buttons.forEach(button => { button.disabled = true; });
  const topic = ui.lessonTopic.value;
  setModuleStatus(ui.lessonStatus, 'Preparing a studio lesson…', 'loading');
  try {
    const result = await requestAiModule('/api/learn', { topic, level: ui.lessonLevel.value });
    renderLesson(result.lesson);
    setModuleStatus(ui.lessonStatus, 'Lesson ready. Try the exercise in a session.');
  } catch (error) {
    setModuleStatus(ui.lessonStatus, error.message || 'The lesson engine could not respond.', 'error');
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

function generateQuickLesson() {
  const topic = ui.lessonTopic.value;
  const level = ui.lessonLevel.value;
  const guide = quickLessons[topic];
  renderLesson({ ...guide, title: topic + ' · ' + level, exercise: practice(topic, level, guide.exercise) });
  setModuleStatus(ui.lessonStatus, 'Quick lesson loaded offline. No API request was made.');
}

const draft = byId('lyrics-editor');
const notes = byId('writer-notes');
const swap = byId('previous-lyrics');
function updateDraftActions() {
  ui.copyLyrics.disabled = byId('save-lyrics').disabled = !draft.value.trim();
}

function showDraft(next) {
  previousDraft = draft.value.trim() ? { text: draft.value, notes: notes.textContent } : null;
  draft.value = next.text;
  draft.scrollTop = 0;
  notes.textContent = next.notes;
  notes.hidden = !next.notes;
  swap.hidden = !previousDraft;
  updateDraftActions();
}

draft.addEventListener('input', updateDraftActions);
swap.onclick = () => {
  showDraft(previousDraft);
  setModuleStatus(ui.lyricsStatus, 'Previous draft restored.');
};
byId('save-lyrics').onclick = () => downloadBlob(new Blob([draft.value], { type: 'text/plain;charset=utf-8' }), 'Beat-Buddy-Lyrics.txt');

async function generateLyricsDraft() {
  const button = byId('generate-lyrics');
  if (button.disabled) return;
  const theme = ui.lyricsTheme.value.trim();
  if (!theme) {
    setModuleStatus(ui.lyricsStatus, 'Describe what the song means to you first.', 'error');
    ui.lyricsTheme.focus();
    return;
  }
  button.disabled = true;
  setModuleStatus(ui.lyricsStatus, 'Finding a hook and shaping the verses…', 'loading');
  try {
    const structure = ui.lyricsStructure.value;
    const result = await requestAiModule('/api/lyrics', {
      theme,
      style: ui.lyricsStyle.value,
      mood: ui.lyricsMood.value,
      language: ui.lyricsLanguage.value.trim() || 'English',
      structure
    });
    showDraft({ text: lyricText(result.lyrics, structure), notes: result.lyrics.writerNotes?.join('\n') || '' });
    setModuleStatus(ui.lyricsStatus, 'Draft ready. Rewrite any line so it sounds like you.');
  } catch (error) {
    setModuleStatus(ui.lyricsStatus, error.message || 'The lyric writer could not respond.', 'error');
  } finally {
    button.disabled = false;
  }
}

async function copyLyrics() {
  if (!draft.value.trim()) return;
  try {
    await navigator.clipboard.writeText(draft.value);
    setModuleStatus(ui.lyricsStatus, 'Lyrics copied to clipboard.');
  } catch {
    draft.focus();
    draft.select();
    setModuleStatus(ui.lyricsStatus, 'Clipboard blocked. Press Ctrl+C to copy the selected lyrics.', 'error');
  }
}

function renderBlueprint(blueprint) {
  currentBlueprint = blueprint;
  ui.pluginOutput.className = 'module-output blueprint-card';
  ui.pluginOutput.replaceChildren();
  addTextElement(ui.pluginOutput, 'span', 'idea-index', 'PLUGIN SPEC // DESIGN BLUEPRINT');
  addTextElement(ui.pluginOutput, 'h3', '', blueprint.name);
  addTextElement(ui.pluginOutput, 'span', 'idea-style', `${blueprint.kind} · ${blueprint.difficulty}`);
  addTextElement(ui.pluginOutput, 'p', '', blueprint.description);
  addTextElement(ui.pluginOutput, 'p', 'plugin-usecase', `USE CASE // ${blueprint.useCase}`);
  if (blueprint.controls?.length) {
    addTextElement(ui.pluginOutput, 'h4', 'lesson-subtitle', 'FRONT PANEL CONTROLS');
    const controlGrid = document.createElement('div');
    controlGrid.className = 'control-blueprint-grid';
    blueprint.controls.forEach(control => {
      const card = document.createElement('div');
      card.className = 'control-blueprint';
      addTextElement(card, 'strong', '', control.name);
      addTextElement(card, 'p', '', control.purpose);
      addTextElement(card, 'span', '', control.startingPoint);
      controlGrid.append(card);
    });
    ui.pluginOutput.append(controlGrid);
  }
  const addNumbered = (title, items) => {
    if (!items?.length) return;
    addTextElement(ui.pluginOutput, 'h4', 'lesson-subtitle', title);
    const list = document.createElement('ol');
    list.className = 'lesson-steps';
    items.forEach(item => addTextElement(list, 'li', '', item));
    ui.pluginOutput.append(list);
  };
  addNumbered('SIGNAL FLOW', blueprint.signalFlow);
  if (blueprint.stockPlugins?.length) addTextElement(ui.pluginOutput, 'div', 'idea-palette', `FL STUDIO PARTS // ${blueprint.stockPlugins.join('  /  ')}`);
  addNumbered('BUILD IT IN FL STUDIO', blueprint.flStudioBuildSteps);
  const notice = document.createElement('p');
  notice.className = 'blueprint-notice';
  notice.textContent = blueprint.deliverable || 'Blueprint only. This is not a compiled or installable VST plug-in.';
  ui.pluginOutput.append(notice);
  ui.exportBlueprint.disabled = byId('save-guide').disabled = false;
}

async function generatePluginBlueprint() {
  const buttons = [byId('forge-plugin'), byId('offline-plugin')];
  if (buttons[0].disabled) return;
  const brief = ui.pluginBrief.value.trim();
  if (!brief) {
    setModuleStatus(ui.pluginStatus, 'Describe the sound you wish existed first.', 'error');
    ui.pluginBrief.focus();
    return;
  }
  buttons.forEach(button => { button.disabled = true; });
  setModuleStatus(ui.pluginStatus, 'Designing controls and signal flow…', 'loading');
  try {
    const result = await requestAiModule('/api/plugin', { brief, kind: ui.pluginKind.value, use: ui.pluginUse.value });
    renderBlueprint(result.blueprint);
    setModuleStatus(ui.pluginStatus, 'Blueprint ready. Use the build steps to recreate it in FL Studio.');
  } catch (error) {
    setModuleStatus(ui.pluginStatus, error.message || 'The plugin designer could not respond.', 'error');
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

byId('save-guide').onclick = () => {
  downloadBlob(new Blob([ui.pluginOutput.innerText], { type: 'text/plain;charset=utf-8' }), 'Beat-Buddy-Guide.txt');
};

function generateOfflineBlueprint() {
  const use = ui.pluginUse.value;
  const kind = ui.pluginKind.value === 'Surprise me'
    ? (use === 'Drums' ? 'Drum tool' : ['Mix bus', 'Vocal'].includes(use) ? 'Effect' : 'Instrument / synth')
    : ui.pluginKind.value;
  const kit = kind === 'Drum tool';
  const fx = kind === 'Effect';
  const pad = use === 'Pad';
  const bass = use === 'Bass';
  const source = kit ? 'FPC' : '3x Osc';
  const parts = fx ? ['Fruity Parametric EQ 2', 'Fruity Reeverb 2']
    : [source, 'Fruity Parametric EQ 2'];
  const controls = kit ? [
    ['Pad volume', 'Balance the kit.', 'Set kick first, then bring in snare and hats.'],
    ['Pad pan', 'Place percussion.', 'Center the kick and snare. Pan hats slightly right.'],
    ['Velocity', 'Give repeated hits different accents.', 'Alternate 90 and 65 on hats in the piano roll.']
  ] : fx ? [
    ['EQ', 'Reduce boxiness.', 'Try a broad 2 dB cut near 350 Hz and compare.'],
    ['Decay', 'Set the room length.', pad ? 'Try 2 seconds.' : 'Try 0.6 seconds.'],
    ['Wet', 'Blend in the room.', bass || use === 'Mix bus' ? 'Start at 1% with dry at 100%.' : 'Start at 8% with dry at 100%.']
  ] : [
    ['Waveform', 'Set the tone of oscillator 1.', bass ? 'Sine for a smooth low end.' : pad ? 'Triangle for a softer tone.' : 'Saw for a bright attack.'],
    ['Attack', 'Shape the start of each note.', pad ? 'Start near 250 ms.' : 'Start near 5 ms.'],
    ['Release', 'Control overlap.', pad ? 'Start near 700 ms.' : 'Try 80 ms for clear gaps.']
  ];
  renderBlueprint({
    name: kit ? 'FPC · Pocket kit' : use + (fx ? ' · Small room' : ' · Oscillator patch'),
    kind,
    description: ui.pluginBrief.value.trim() || 'A starting point built with FL Studio stock tools.',
    useCase: kit ? 'Build a playable kit for the ' + use.toLowerCase() + ' part.' : 'Shape your ' + use.toLowerCase() + ' sound.',
    controls: controls.map(([name, purpose, startingPoint]) => ({ name, purpose, startingPoint })),
    signalFlow: [parts.join(' → ') + ' → Mixer output'],
    stockPlugins: parts,
    flStudioBuildSteps: fx ? [
      'Select the ' + use.toLowerCase() + ' mixer insert. Add Fruity Parametric EQ 2 followed by Fruity Reeverb 2.',
      'Play a loop. Adjust EQ first, then bring up the wet signal slowly.',
      'Bypass both effects and compare at the same loudness.'
    ] : [
      'Add ' + source + ' to the Channel Rack and route it to a free mixer insert.',
      kit ? 'Load a kit preset. Audition pads and draw a kick, snare and hat pattern.' : 'Turn down oscillators 2 and 3. Choose the waveform for oscillator 1 and enable the channel volume envelope.',
      'Apply the starting settings above. Add Fruity Parametric EQ 2 on the mixer insert and cut only frequencies that mask other parts.'
    ],
    difficulty: 'Beginner',
    deliverable: 'Offline starter blueprint. This app does not compile or install a VST plug-in.'
  });
  setModuleStatus(ui.pluginStatus, 'Offline starter blueprint ready. No API request was made.');
}

function exportBlueprint() {
  if (!currentBlueprint) return;
  const file = { app: 'Beat Buddy', formatVersion: 1, exportedAt: new Date().toISOString(), blueprint: currentBlueprint };
  const safeName = currentBlueprint.name.replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '-') || 'plugin-blueprint';
  downloadBlob(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }), `${safeName}.beatbuddy-plugin-blueprint.json`);
  setModuleStatus(ui.pluginStatus, 'Blueprint JSON exported. It contains the design spec, not a VST binary.');
}

const editor = createEditor({
  changed(index) {
    renderProject(project, true);
    refreshChannel(index);
  },
  mixChanged() { setMix(); sendToHost(); },
  report: message => setStatus(message, 'error')
});

byId('blank-project').onclick = () => {
  const settings = selectedRequest();
  if (!settings.trackTypes.length) return setStatus('Select at least one track first.', 'error');
  project = makeOfflineSketch({ ...settings, genre: byId('genre').value });
  activeBreak = null;
  project.title = 'Untitled beat';
  project.summary = 'Choose a lane and draw notes or tap drum steps.';
  project.chordProgression = [];
  for (const part of project.tracks) part.notes = [];
  renderProject(project);
  setStatus('Empty tracks ready. Add a note to enable playback.');
};

let pattern = null;
let range = null;
let exporting = false;

function songTime() {
  const count = project.sections ? project.bars : +byId('song-length').value;
  const seconds = Math.round(count * 240 / project.bpm);
  byId('song-time').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function renderBuilder() {
  const song = !!project.sections;
  range = null;
  if (!song) pattern = null;
  byId('song-builder').hidden = false;
  byId('song-length').hidden = byId('song-form').hidden = byId('build-song').hidden = song;
  byId('restore-pattern').hidden = !song || !pattern;
  const list = byId('song-sections');
  list.replaceChildren();
  songTime();
  if (!song) return;
  byId('song-length').value = project.bars;
  byId('song-form').value = project.form;
  for (const section of [null, ...project.sections]) {
    const button = addTextElement(list, 'button', '', section?.name || 'Full song');
    button.type = 'button';
    button.dataset.kind = section?.name || '';
    button.setAttribute('aria-pressed', String(!section));
    const first = section?.start || 0;
    addTextElement(button, 'span', '', (first + 1) + '–' + (first + (section?.bars || project.bars)));
    button.onclick = () => {
      const resume = !!playing;
      stopPreview();
      range = section;
      for (const other of list.children) other.setAttribute('aria-pressed', String(other === button));
      editor.open(+byId('edit-track').value, first);
      setStatus(section ? 'Previewing ' + section.name + ' only. Exports include the full song.' : 'Full song selected.');
      if (resume) playPreview();
    };
  }
}

byId('song-length').onchange = songTime;
byId('build-song').onclick = () => {
  try {
    const song = arrangeSong(project, byId('song-form').value, +byId('song-length').value, !!activeBreak);
    pattern = project;
    project = song;
    locks.clear();
    renderProject(project);
    setStatus('Song ready · ' + project.bars + ' bars. Edit the new sections or restore the original pattern.');
  } catch (error) { setStatus(error.message, 'error'); }
};
byId('restore-pattern').onclick = () => {
  if (!pattern || !confirm('Restore the original pattern? This replaces the song and its edits. Save the song first to keep both.')) return;
  project = pattern;
  renderProject(project);
  ui.bars.value = project.bars;
  ui.bpm.value = project.bpm;
  setStatus('Original pattern restored.');
};

async function exportWav() {
  if (!project || exporting) return;
  stopPreview();
  exporting = true;
  const button = byId('export-wav');
  button.disabled = true;
  button.textContent = 'Rendering…';
  try {
    const snapshot = structuredClone(project);
    const rate = getAudioContext().sampleRate;
    const blob = await renderWav(snapshot, rate, playbackSamples(), message => setStatus(message, 'loading'));
    const title = snapshot.title.replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '-') || 'Beat-Buddy';
    downloadBlob(blob, title + '.wav');
    setStatus('Stereo WAV exported · ' + rate + ' Hz · 16-bit · ' + snapshot.bars + ' bars.');
  } catch (error) {
    setStatus(error.message || 'WAV export failed.', 'error');
  } finally {
    exporting = false;
    button.disabled = !project.tracks.some(t => t.notes.length);
    button.textContent = 'Export WAV ↓';
  }
}
byId('export-wav').onclick = exportWav;

function renderProject(value, editing = false) {
  if (activeBreak && !value.tracks.some(t => t.role === 'drums')) activeBreak = null;
  updateBreakLabel();
  if (!editing) stopPreview();
  if (!editing) { library.sync(value); renderBuilder(); }
  byId('reroll').disabled = !value.genre || !!value.sections;
  ui.title.textContent = value.title || 'Untitled idea';
  ui.summary.textContent = value.summary || 'Arrangement generated. Make it yours in the Piano Roll.';
  ui.meter.textContent = `${value.bars} bars / 4⁄4`;
  ui.tempo.textContent = `${value.bpm} BPM`;
  ui.progression.replaceChildren();
  if (!value.sections && Array.isArray(value.chordProgression) && value.chordProgression.length) {
    for (const chord of value.chordProgression) {
      const pill = document.createElement('span');
      pill.className = 'chord-pill';
      pill.textContent = chord;
      ui.progression.append(pill);
    }
    ui.progression.hidden = false;
  } else {
    ui.progression.hidden = true;
  }

  ui.arrangement.className = value.sections ? 'arrangement long-song' : 'arrangement';
  ui.arrangement.replaceChildren();
  let totalNotes = 0;
  for (const track of value.tracks) {
    totalNotes += track.notes.length;
    const row = document.createElement('div');
    row.className = 'track-row';
    row.dataset.role = track.role;

    const name = document.createElement('div');
    name.className = 'track-name';
    const strong = document.createElement('strong');
    strong.textContent = activeBreak && track.role === 'drums' ? 'Break loop' : track.name || roleLabels[track.role] || 'Track';
    const role = document.createElement('span');
    role.textContent = roleLabels[track.role] || track.role;
    name.append(strong, role);
    if (value.genre && !value.sections) {
      const lock = addTextElement(name, 'button', 'lock-part', '');
      lock.type = 'button';
      lock.setAttribute('aria-label', 'Lock ' + role.textContent + ' for offline sketches');
      function refresh() {
        lock.setAttribute('aria-pressed', String(locks.has(track.role)));
        lock.textContent = locks.has(track.role) ? 'Locked' : 'Lock';
      }
      lock.addEventListener('click', () => {
        if (locks.has(track.role)) locks.delete(track.role);
        else locks.add(track.role);
        refresh();
      });
      refresh();
    }

    const lane = document.createElement('div');
    lane.className = 'track-lane';
    lane.setAttribute('aria-label', `${strong.textContent}: ${track.notes.length} MIDI notes`);
    lane.style.setProperty('--bars', value.bars);
    for (let bar = 1; bar < value.bars; bar += 1) {
      const line = document.createElement('i');
      line.className = 'bar-line';
      line.style.left = `${(bar / value.bars) * 100}%`;
      lane.append(line);
    }

    const maxPitch = track.notes.length ? Math.max(...track.notes.map(note => note.pitch)) : 80;
    const minPitch = track.notes.length ? Math.min(...track.notes.map(note => note.pitch)) : 40;
    const span = Math.max(12, maxPitch - minPitch);
    const totalBeats = value.bars * 4;
    for (const note of track.notes) {
      const block = document.createElement('i');
      block.className = 'midi-note';
      const left = Math.min(99.7, Math.max(0, (note.startBeat / totalBeats) * 100));
      const width = Math.min(100 - left, Math.max(value.sections ? .05 : .5, (note.durationBeats / totalBeats) * 100));
      const top = 7 + ((maxPitch - note.pitch) / span) * 38;
      block.style.left = `${left}%`;
      block.style.width = `${width}%`;
      block.style.top = `${top}px`;
      block.title = `${midiName(note.pitch)} · beat ${note.startBeat.toFixed(2)} · ${note.durationBeats.toFixed(2)} beats`;
      lane.append(block);
    }
    const trackIndex = value.tracks.indexOf(track);
    lane.tabIndex = 0;
    lane.setAttribute('role', 'button');
    lane.title = 'Edit this track and bar';
    lane.onclick = event => {
      const rect = lane.getBoundingClientRect();
      const bar = Math.max(0, Math.min(value.bars - 1, Math.floor((event.clientX - rect.left) / rect.width * value.bars)));
      editor.open(trackIndex, bar);
    };
    lane.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); editor.open(trackIndex); }
    };
    row.append(name, lane);
    ui.arrangement.append(row);
  }

  ui.trackCount.textContent = `${value.tracks.length} tracks · ${totalNotes} notes`;
  ui.preview.disabled = !!playing || totalNotes === 0;
  byId('edit-play').disabled = !playing && totalNotes === 0;
  byId('build-song').disabled = totalNotes === 0;
  byId('export-wav').disabled = exporting || totalNotes === 0;
  ui.exportMidi.disabled = totalNotes === 0;
  ui.saveProject.disabled = false;
  ui.stopPreview.disabled = !playing;
  if (!editing) editor.load(value);
  if (host && !editing) {
    showOutputs(value);
    byId('drag-part').replaceChildren(new Option('All tracks','all'),
      ...value.tracks.map((t,i) => new Option(t.name, String(i))));
  }
  byId('drag-midi').disabled = totalNotes === 0;
  byId('native-play').disabled = totalNotes === 0 || hostTransport === 1;
  sendToHost();
}

function midiName(note) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[note % 12]}${Math.floor(note / 12) - 1}`;
}

function stopPreview() {
  if (playing) {
    cancelAnimationFrame(playing.frame);
    for (const channel of playing.channels) {
      channel.source.onended = null;
      channel.source.stop();
      channel.source.disconnect();
      channel.pan.disconnect();
    }
    playing.master.disconnect();
    playing = null;
    setStatus('Preview stopped. Your edits are ready to save or export.');
  }
  editor.position(null);
  ui.arrangement.style.removeProperty('--playhead');
  ui.stopPreview.disabled = true;
  ui.preview.disabled = !project?.tracks.some(track => track.notes.length);
  byId('edit-play').textContent = '▶ Play';
  byId('edit-play').disabled = ui.preview.disabled;
}

function getAudioContext() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) throw new Error('Audio preview is unavailable in this browser.');
  return audioContext ||= new Audio();
}

function setMix() {
  if (!playing) return;
  mixerLevels(project.tracks).forEach(({ gain, pan }, i) => {
    const channel = playing.channels[i];
    channel.gain.gain.setTargetAtTime(gain, audioContext.currentTime, .008);
    channel.pan.pan.setTargetAtTime(pan, audioContext.currentTime, .008);
  });
}

function trackSource(part) {
  const source = makeSource(audioContext, range ? { ...project, bars: range.bars, firstBar: range.start } : project, sectionTrack(part, range), playbackSamples());
  source.loop = byId('loop').checked;
  return source;
}

function refreshChannel(index) {
  if (!playing) return;
  const channel = playing.channels[index];
  const source = trackSource(project.tracks[index]);
  const now = Math.max(playing.start, audioContext.currentTime);
  const elapsed = now - playing.start;
  if (!source.loop && elapsed >= playing.duration) return;
  channel.source.onended = null;
  channel.source.stop();
  channel.source.disconnect();
  channel.source = source;
  source.connect(channel.gain);
  if (!index) source.onended = stopPreview;
  source.start(now, elapsed % playing.duration);
}

async function playPreview() {
  if (!project || playing) return;
  if (hostTransport === 2) host.postMessage('stop');
  if (hostTransport === 1 && byId('host-sync').checked) {
    setStatus('Stop host playback or turn off Play with host before using studio preview.');
    return;
  }
  ui.preview.disabled = true;
  try {
    const ctx = getAudioContext();
    await ctx.resume();
    if (playing) return;
    const master = makeMaster(ctx);
    const levels = mixerLevels(project.tracks);
    const channels = project.tracks.map((part, i) => makeChannel(ctx, trackSource(part), master, levels[i]));
    const start = ctx.currentTime + .025;
    const duration = channels[0].source.buffer.duration;
    playing = { master, channels, start, duration };
    channels[0].source.onended = stopPreview;
    for (const channel of channels) channel.source.start(start);
    function tick() {
      const pos = Math.max(0, ctx.currentTime - start) % duration;
      const currentBar = (range?.start || 0) + pos / duration * (range?.bars || project.bars);
      editor.position(currentBar * 4);
      ui.arrangement.style.setProperty('--playhead', currentBar / project.bars * 100 + '%');
      playing.frame = requestAnimationFrame(tick);
    }
    tick();
    byId('edit-play').textContent = '■ Stop';
    ui.preview.disabled = true;
    ui.stopPreview.disabled = false;
    setStatus('Preview playing · edit the pattern or adjust the mixer as you listen.');
  } catch (error) {
    stopPreview();
    setStatus(error.message, 'error');
  }
}

byId('edit-play').onclick = () => playing ? stopPreview() : playPreview();
for (const toggle of [byId('loop'), byId('edit-loop')]) {
  toggle.onchange = () => {
    byId('loop').checked = byId('edit-loop').checked = toggle.checked;
    for (const channel of playing?.channels || []) channel.source.loop = toggle.checked;
  };
}

let importingProject = false;
const packs = initPacks(getAudioContext, next => {
  samples = next;
  stopPreview();
  if (!importingProject) sendToHost();
}, downloadBlob);

document.querySelectorAll('[data-pick]').forEach(button => {
  button.onclick = () => byId(button.dataset.pick).click();
});
let candidate = null, selection = 0;
const breakInfo = byId('break-info');
const breakBars = byId('break-bars');
function describeLoop() {
  if (!candidate) return;
  const sourceBpm = Number(breakBars.value) * 240 / candidate.buffer.duration;
  const target = project?.bpm || Number(ui.bpm.value);
  breakInfo.textContent = 'Source ≈ ' + sourceBpm.toFixed(1) + ' BPM · Beat ' + target + ' BPM. ' +
    (sourceBpm < 60 || sourceBpm > 220 ? 'Double-check the loop length. ' : '') +
    'Sync changes speed and pitch. New songs use ' + (host && byId('host-sync').checked ? 'host tempo.' :
      tempoEdited ? 'your tempo.' : 'the loop tempo unless you type a tempo.');
}
byId('break-file').onchange = async () => {
  const request = ++selection;
  candidate = null;
  byId('break-sync').disabled = byId('break-build').disabled = true;
  breakInfo.textContent = 'Reading loop…';
  try {
    const source = await packs.readLoop();
    if (request !== selection) return;
    if (!source) { breakInfo.textContent = 'Choose a loop from your WAVs.'; return; }
    if (source.buffer.duration < .5 || source.buffer.duration > 24) throw new Error('Choose a loop from 0.5 to 24 seconds.');
    candidate = source;
    breakBars.value = guessBars(source.buffer.duration, source.name, project?.bpm || Number(ui.bpm.value));
    byId('break-sync').disabled = byId('break-build').disabled = false;
    describeLoop();
  } catch (error) { if (request === selection) breakInfo.textContent = error.message; }
};
breakBars.onchange = describeLoop;
ui.bpm.addEventListener('change', () => {
  if (activeBreak && project && ui.bpm.value && ui.bpm.validity.valid && !(host && byId('host-sync').checked)) {
    stopPreview();
    project.bpm = Number(ui.bpm.value);
    if (pattern) pattern.bpm = project.bpm;
    ui.tempo.textContent = project.bpm + ' BPM';
    songTime();
    sendToHost();
    setStatus('Break and song synced to ' + project.bpm + ' BPM. Press Preview to listen.');
  }
  describeLoop();
});

function useBreak(build) {
  if (!candidate) return;
  try {
    const bars = Number(breakBars.value);
    const loop = prepareBreak(candidate.buffer, bars);
    if (build && project && !confirm('Build a new song? This replaces the current arrangement. Cancel and save it first to keep a copy.')) return;
    if (build || !project) {
      const request = selectedRequest();
      request.genre = byId('genre').value;
      if (request.genre === 'auto' && !request.prompt) request.genre = 'jungle';
      request.bars = Math.max(request.bars, bars, build ? 4 : 1);
      request.seed = byId('seed').value;
      if (!request.trackTypes.includes('drums')) request.trackTypes.push('drums');
      if (build && !request.trackTypes.includes('bass')) request.trackTypes.push('bass');
      if (build && !tempoEdited && !(host && byId('host-sync').checked)) {
        request.bpm = Math.max(40, Math.min(240, Math.round(bars * 240 / candidate.buffer.duration)));
      }
      const beat = followBreak(makeOfflineSketch(request), loop);
      const next = build ? arrangeSong(beat, 'dance', +byId('break-length').value, true) : beat;
      loadProject({ arrangement: next, pattern: build ? beat : null, kit: packs.kit, breakAudio: loop.text });
    } else {
      if (project.bars < bars) throw new Error('This break is longer than your pattern. Build a song to use the whole loop.');
      addBreakLane(project, loop);
      const drums = document.querySelector('.track-chip input[value="drums"]');
      drums.checked = true;
      drums.closest('.track-chip').classList.add('selected');
      activeBreak = loop;
      renderProject(project);
    }
    byId('kit-panel').open = true;
    setStatus(build ? 'Song ready. The bass follows the strongest drum accents. Press Preview.' : 'Break synced. Press Preview to hear it with the other parts.');
  } catch (error) { byId('break-status').textContent = error.message; }
}
byId('break-sync').onclick = () => useBreak(false);
byId('break-build').onclick = () => useBreak(true);
byId('break-clear').onclick = () => {
  activeBreak = null;
  if (project) renderProject(project);
  setStatus('Programmed drums restored.');
};

function updateBreakLabel() {
  const banner = byId('break-banner');
  banner.hidden = byId('break-clear').hidden = !activeBreak;
  banner.textContent = activeBreak ? 'Synced break · ' + activeBreak.bars + ' bar' + (activeBreak.bars === 1 ? '' : 's') +
    '. The loop plays in bars with drum notes. Empty a bar to silence it. MIDI exports notes only.' : '';
  byId('break-status').textContent = activeBreak ? 'Synced to the project. Save project to keep this loop.' : '';
  describeLoop();
}

function playbackSamples() {
  return activeBreak ? { ...samples, breakLoop: activeBreak } : samples;
}

let tempoEdited = false;
ui.bpm.addEventListener('input', () => { tempoEdited = true; });
function chooseStyle(id) {
  byId('genre').value = id;
  const tempo = { jungle: 165, dnb: 174, lofi: 78, trap: 140, drill: 142, boom: 92, phonk: 135, house: 124, techno: 132 }[id];
  const followsHost = host && byId('host-sync').checked;
  if (tempo && !followsHost) { ui.bpm.value = tempo; tempoEdited = false; }
  describeLoop();
  if (tempo) setStatus(followsHost
    ? 'FL Studio controls tempo. For ' + styles[id].name + ', try ' + tempo + ' BPM in FL Studio.'
    : styles[id].name + ' · ' + tempo + ' BPM suggested. Change Tempo or press Make a beat.');
}
byId('genre').onchange = e => chooseStyle(e.target.value);
document.querySelectorAll('[data-style]').forEach(button => {
  button.onclick = () => chooseStyle(button.dataset.style);
});

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportMidi() {
  if (!project) return;
  const safeTitle = project.title.replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '-') || 'Beat-Buddy-idea';
  const midi = buildMidi(project);
  downloadBlob(new Blob([midi], { type: 'audio/midi' }), `${safeTitle}.mid`);
  setStatus('MIDI exported. Drag the file into FL Studio’s Piano Roll to edit every note.', 'ready');
}

function saveProject() {
  if (!project) return;
  const safeTitle = project.title.replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '-') || 'Beat-Buddy-project';
  const data = { app: 'Beat Buddy', formatVersion: 6, routes: trackRoutes(project, routes, !!activeBreak), breakAudio: activeBreak?.text, kit: packs.kit, arrangement: project, ...(pattern && { pattern }) };
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${safeTitle}.beatbuddy.json`);
  setStatus('Project saved without your API key.', 'ready');
}

function loadProject(value) {
    const loaded = sanitiseProject(value);
    const original = loaded.sections && value.pattern ? sanitiseProject(value.pattern) : null;
    const loop = restoreBreak(value.breakAudio);
    if (loop && loaded.tracks.filter(t => t.role === 'drums').length !== 1) throw new Error('A synced break needs exactly one drum track.');
    importingProject = true;
    try { packs.restore(value.kit); } finally { importingProject = false; }
    pattern = original && !original.sections ? original : null;
    activeBreak = loop;
    if (loop) byId('kit-panel').open = true;
    project = loaded;
    routes = trackRoutes(loaded, value.routes, !!loop);
    routedParts = routeKeys(loaded);
    locks.clear();
    byId('genre').value = project.genre || 'auto';
    byId('seed').value = project.seed || '';
    document.querySelectorAll('.track-chip input').forEach(input => {
      input.checked = project.tracks.some(track => track.role === input.value);
      input.closest('.track-chip').classList.toggle('selected', input.checked);
    });
    ui.bpm.value = String(project.bpm);
    ui.key.value = project.key;
    ui.scale.value = project.scale;
    ui.bars.value = String(project.sections ? pattern?.bars || 4 : project.bars);
    ui.swing.value = String(project.swing);
    byId('swing-value').textContent = `${project.swing}%`;
    renderProject(project);
}

async function openProject(file) {
  try {
    if (!file.size || file.size > 16 * 1024 * 1024) throw new Error('Choose a Beat Buddy project up to 16 MiB.');
    const data = await file.text();
    let value;
    try { value = JSON.parse(data); } catch { throw new Error('Choose a valid Beat Buddy project JSON file.'); }
    loadProject(value);
    setStatus('Project opened. Your API key was not part of the project file.', 'ready');
  } catch (error) {
    setStatus(error.message || 'Could not open that project file.', 'error');
  } finally {
    ui.openProject.value = '';
  }
}

const bridgeTempo = Number(new URLSearchParams(window.location.search).get('bpm'));
if (Number.isFinite(bridgeTempo) && bridgeTempo >= 40 && bridgeTempo <= 240) {
  ui.bpm.value = String(Math.round(bridgeTempo));
  ui.tempo.textContent = `${Math.round(bridgeTempo)} BPM`;
  setStatus(`Opened from the Beat Buddy plug-in at ${Math.round(bridgeTempo)} BPM.`, 'ready');
}

document.querySelectorAll('.track-chip input').forEach(input => {
  input.addEventListener('change', () => input.closest('.track-chip').classList.toggle('selected', input.checked));
});
document.querySelectorAll('.tool-tab').forEach(button => button.addEventListener('click', () => activateWorkspace(button.dataset.workspace)));
ui.generate.addEventListener('click', generateArrangement);
ui.offlineGenerate.addEventListener('click', () => createOfflineSketch());
byId('reroll').addEventListener('click', () => createOfflineSketch(true));
ui.aiCoach.addEventListener('click', generateAiRecommendation);
ui.offlineCoach.addEventListener('click', generateOfflineRecommendation);
ui.exportRecipes.addEventListener('click', exportPluginRecipes);
byId('generate-ideas').addEventListener('click', generateIdeaDirections);
byId('offline-ideas').addEventListener('click', generateOfflineIdeas);
byId('generate-lesson').addEventListener('click', generateAiLesson);
byId('offline-lesson').addEventListener('click', generateQuickLesson);
byId('generate-lyrics').addEventListener('click', generateLyricsDraft);
ui.copyLyrics.addEventListener('click', copyLyrics);
byId('forge-plugin').addEventListener('click', generatePluginBlueprint);
byId('offline-plugin').addEventListener('click', generateOfflineBlueprint);
ui.exportBlueprint.addEventListener('click', exportBlueprint);
ui.chatForm.addEventListener('submit', event => {
  event.preventDefault();
  sendProducerMessage();
});
ui.chatInput.addEventListener('input', () => { ui.chatCount.textContent = ui.chatInput.value.length + ' / 1600'; });
ui.chatInput.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendProducerMessage();
  }
});
ui.chatClear.addEventListener('click', () => resetProducerChat());
document.querySelectorAll('[data-chat-prompt]').forEach(button => button.addEventListener('click', () => {
  if (ui.chatInput.value.trim()) {
    setModuleStatus(ui.chatStatus, 'Send or clear your draft before choosing a quick start.', 'error');
    return;
  }
  setComposer(button.dataset.chatPrompt || '');
  ui.chatInput.focus();
}));
ui.preview.addEventListener('click', playPreview);
ui.stopPreview.addEventListener('click', stopPreview);
ui.exportMidi.addEventListener('click', exportMidi);
ui.saveProject.addEventListener('click', saveProject);
ui.openProject.addEventListener('change', event => {
  if (event.target.files?.[0]) openProject(event.target.files[0]);
});
ui.swing.addEventListener('input', () => { byId('swing-value').textContent = `${ui.swing.value}%`; });
ui.prompt.addEventListener('input', () => { ui.promptCount.textContent = `${ui.prompt.value.length} / 2000`; });
byId('toggle-key').addEventListener('click', event => {
  clearTimeout(hideTimer);
  const showing = ui.apiKey.type === 'text';
  if (!showing) hideTimer = setTimeout(concealKey, 10000);
  ui.apiKey.type = showing ? 'password' : 'text';
  event.currentTarget.setAttribute('aria-label', showing ? 'Show API key' : 'Hide API key');
});

window.addEventListener('beforeunload', stopPreview);

const host = new URLSearchParams(location.search).get('instrument') === '1' && window.chrome?.webview;
const library = initLibrary({
  context:getAudioContext, post:studioPost, route:i=>routes[i],
  hasKit:()=>!!packs.kit, hasBreak:()=>!!activeBreak,
  update(index){
    if(host)host.postMessage(hostSnapshot(project,pattern,byId('host-sync').checked,packs.kit,activeBreak?.text,routes));
    refreshChannel(index);
  }
});
let hostTransport = 0;
let restoring = false;
function sendToHost() {
  if (!host || restoring || !project) return;
  try {
    host.postMessage(hostSnapshot(project, pattern, byId('host-sync').checked, packs.kit, activeBreak?.text, routes));
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

if (host) {
  document.body.classList.add('instrument');
  byId('host-bar').hidden = false;
  byId('sounds-toggle').onclick = () => {
    const panel = byId('sounds');
    panel.hidden = !panel.hidden;
    byId('sounds-toggle').setAttribute('aria-expanded', String(!panel.hidden));
  };
  for (const action of ['guest-load','guest-edit','guest-remove']) {
    byId(action).onclick = () => {
      if (action === 'guest-load' && !confirm('Only load instruments you trust. A VST3 runs inside your DAW and can crash it. Save your project first. Loading a new sound replaces the current slot. Continue?')) return;
      host.postMessage(action);
    };
  }
  byId('host-sync').onchange = sendToHost;
  byId('native-play').onclick = () => {
    stopPreview();
    host.postMessage(hostTransport === 2 ? 'stop' : 'listen');
  };
  byId('drag-midi').onpointerdown = event => {
    if (event.button !== 0 || !project) return;
    event.preventDefault();
    host.postMessage(dragMessage(project, byId('drag-part').value));
  };
  host.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string') return;
    if (data.startsWith('restore:')) {
      restoring = true;
      try {
        const saved = JSON.parse(data.slice(8));
        if (saved) {
          byId('host-sync').checked = saved.sync !== false;
          loadProject(saved);
          host.postMessage('restored');
          setStatus('Arrangement restored from the host.');
        } else if (project) location.reload();
      } catch {
        setStatus('Could not restore the host arrangement.', 'error');
      } finally { restoring = false; }
    } else if (data.startsWith('host:')) {
      const [tempo100, running, beat100, guest = 0] = data.slice(5).split(',').map(Number);
      const bpm = tempo100 / 100;
      const loaded = guest > 0 || guest === -2;
      byId('guest-edit').disabled = byId('guest-remove').disabled = !loaded;
      byId('guest-status').textContent = ({
        1:'VST3 loaded · assign a track to Hosted VST3', 2:'Loaded without an editor · using current sound',
        '-1':'Could not load. Choose a stereo VST3 instrument.', '-2':'Incompatible instrument. Previous sound kept.'
      })[guest] || 'No VST3 loaded · hosted tracks use built-in sounds';
      hostTransport = running;
      if (running === 1 && byId('host-sync').checked && playing) stopPreview();
      byId('native-play').textContent = running === 2 ? '■ Stop loop' : '▶ Native loop';
      byId('native-play').disabled = running === 1 || !project?.tracks.some(t => t.notes.length);
      byId('host-clock').textContent = (running === 2 ? 'Native loop' : running ? 'Playing' : 'Stopped') +
        (bpm ? ' · ' + bpm + ' BPM' : ' · Waiting for tempo');
      if (bpm >= 40 && bpm <= 240 && byId('host-sync').checked) {
        const rounded = Math.round(bpm);
        ui.bpm.value = rounded;
        ui.tempo.textContent = rounded + ' BPM';
        if (project && project.bpm !== rounded) {
          project.bpm = rounded;
          songTime();
        }
      }
      if (!playing && project) {
        if (running === 2 || (running && byId('host-sync').checked)) {
          editor.position(beat100 / 100);
          ui.arrangement.style.setProperty('--playhead', beat100 / (project.bars * 4) + '%');
        } else {
          editor.position(null);
          ui.arrangement.style.removeProperty('--playhead');
        }
      }
    } else if (data === 'cancelled') setStatus('Drop cancelled. You can also use Export MIDI.');
    else if (data === 'dropped') setStatus('MIDI file dropped.');
  });
  host.postMessage('ready');
}
