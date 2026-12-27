import { buildMidi, makeOfflineSketch, sanitiseProject } from './music-core.mjs';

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
let audioContext = null;
let activeVoices = [];
let previewTimer = null;
let recommendation = null;
let currentLyrics = null;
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
  spark.textContent = kind === 'loading' ? '◌' : (kind === 'error' ? '!' : '✳');
  const text = document.createElement('span');
  text.textContent = message;
  ui.status.append(spark, text);
}

function selectedTrackTypes() {
  return [...document.querySelectorAll('.track-chip input:checked')].map(input => input.value);
}

function selectedRequest() {
  return {
    apiKey: ui.apiKey.value.trim(),
    model: ui.model.value.trim(),
    bpm: Number(ui.bpm.value),
    key: ui.key.value,
    scale: ui.scale.value,
    bars: Number(ui.bars.value),
    swing: Number(ui.swing.value),
    trackTypes: selectedTrackTypes(),
    prompt: ui.prompt.value.trim()
  };
}

function createOfflineSketch() {
  const request = selectedRequest();
  if (request.trackTypes.length === 0) {
    setStatus('Select at least one track to create.', 'error');
    return;
  }
  project = makeOfflineSketch(request);
  renderProject(project);
  const noteCount = project.tracks.reduce((sum, track) => sum + track.notes.length, 0);
  setStatus(`Offline sketch ready · ${noteCount} notes. No API request was made.`, 'ready');
}

async function generateArrangement() {
  const request = selectedRequest();
  if (!request.apiKey) {
    ui.apiKey.focus();
    setStatus('Add your OpenAI API key to generate an arrangement.', 'error');
    return;
  }
  if (!request.prompt) {
    ui.prompt.focus();
    setStatus('Describe the sound you want first.', 'error');
    return;
  }
  if (request.trackTypes.length === 0) {
    setStatus('Select at least one track to create.', 'error');
    return;
  }

  ui.generate.disabled = true;
  ui.generate.querySelector('span:nth-child(2)').textContent = 'Building your arrangement…';
  setStatus('Writing parts, checking the groove, and arranging your MIDI…', 'loading');

  try {
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store'
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
    project = result.arrangement;
    renderProject(project);
    const count = project.tracks.reduce((sum, track) => sum + track.notes.length, 0);
    setStatus(`Ready · ${count} notes across ${project.tracks.length} tracks. Export MIDI or preview it.`, 'ready');
  } catch (error) {
    setStatus(error.message || 'Could not generate the arrangement. Try again.', 'error');
  } finally {
    ui.generate.disabled = false;
    ui.generate.querySelector('span:nth-child(2)').textContent = 'Generate arrangement';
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
  if (!request.apiKey) {
    ui.apiKey.focus();
    setCoachStatus('Add your OpenAI API key for AI advice, or use the offline recommendation.', 'error');
    return;
  }
  if (!request.prompt) {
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
    const response = await fetch('/api/coach', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store'
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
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

async function requestAiModule(path, payload) {
  const { apiKey, model } = selectedRequest();
  if (!apiKey) throw new Error('Add your OpenAI API key in Beat Lab to use this AI tool.');
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, apiKey, model }),
    cache: 'no-store'
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}

function appendChatMessage(role, content) {
  const row = document.createElement('article');
  row.className = 'chat-message-row ' + (role === 'user' ? 'from-user' : 'from-bot');
  if (role !== 'user') {
    const mark = document.createElement('span');
    mark.className = 'chat-bot-mark';
    mark.textContent = '✳';
    row.append(mark);
  }
  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';
  const speaker = document.createElement('span');
  speaker.className = 'chat-speaker';
  speaker.textContent = role === 'user' ? 'YOU' : 'FL//AI PRODUCER';
  const text = document.createElement('p');
  text.textContent = content;
  bubble.append(speaker, text);
  row.append(bubble);
  ui.chatMessages.append(row);
  ui.chatMessages.scrollTop = ui.chatMessages.scrollHeight;
}

function resetProducerChat() {
  chatMessages = [];
  ui.chatMessages.replaceChildren();
  appendChatMessage('assistant', 'New session. What are you making today? Tell me the mood, sound, or problem and we’ll shape a direction together.');
  setModuleStatus(ui.chatStatus, 'New chat ready. Your key and messages stay in this browser session.');
  ui.chatInput.focus();
}

async function sendProducerMessage(message = ui.chatInput.value) {
  const content = String(message).trim();
  if (!content || ui.chatSend.disabled) return;
  if (!selectedRequest().apiKey) {
    setModuleStatus(ui.chatStatus, 'Add your API key in Beat Lab first. Your message was not sent.', 'error');
    return;
  }
  chatMessages.push({ role: 'user', content });
  chatMessages = chatMessages.slice(-12);
  appendChatMessage('user', content);
  ui.chatInput.value = '';
  ui.chatCount.textContent = '0 / 1600';
  ui.chatSend.disabled = true;
  ui.chatClear.disabled = true;
  setModuleStatus(ui.chatStatus, 'FL//AI is thinking…', 'loading');
  try {
    const result = await requestAiModule('/api/chat', {
      messages: chatMessages.slice(-12),
      context: {
        bpm: Number(ui.bpm.value),
        key: ui.key.value,
        scale: ui.scale.value
      }
    });
    const reply = String(result.reply || '').trim();
    if (!reply) throw new Error('The producer bot returned an empty reply. Try again.');
    chatMessages.push({ role: 'assistant', content: reply });
    chatMessages = chatMessages.slice(-12);
    appendChatMessage('assistant', reply);
    setModuleStatus(ui.chatStatus, 'Reply ready. Ask a follow-up or start a new chat.');
  } catch (error) {
    setModuleStatus(ui.chatStatus, error.message || 'The producer bot could not respond.', 'error');
  } finally {
    ui.chatSend.disabled = false;
    ui.chatClear.disabled = false;
    ui.chatInput.focus();
  }
}

function activateWorkspace(id) {
  document.querySelectorAll('.tool-tab').forEach(button => button.classList.toggle('active', button.dataset.workspace === id));
  document.querySelectorAll('.workspace-panel').forEach(panel => {
    const active = panel.id === id;
    panel.hidden = !active;
    panel.classList.toggle('active', active);
  });
}

function renderIdeas(ideas) {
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
    use.textContent = 'Build this in Beat Lab ↗';
    use.addEventListener('click', () => {
      const styleText = `${idea.style}, ${idea.groove}. Sounds: ${(idea.soundPalette || []).join(', ')}.`;
      ui.prompt.value = `${ui.ideaPrompt.value.trim()} ${styleText}`.trim();
      ui.promptCount.textContent = `${ui.prompt.value.length} / 2000`;
      ui.bpm.value = String(idea.bpm);
      const rootKey = String(idea.key).match(/^(C#|D#|F#|G#|A#|[A-G])/i)?.[0];
      if (rootKey && [...ui.key.options].some(option => option.value.toLowerCase() === rootKey.toLowerCase())) ui.key.value = rootKey;
      activateWorkspace('beat-workspace');
      setStatus(`${idea.title} loaded into Beat Lab at ${idea.bpm} BPM.`, 'ready');
    });
    card.append(use);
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
    renderIdeas(result.ideas || []);
    setModuleStatus(ui.ideasStatus, 'Three directions ready. Load one into Beat Lab to start making it.');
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
    { title: 'Neon Afterhours', style, bpm: tempoHint, key: 'A minor', groove: `Start sparse, then let the drums answer the main motif. Mood cue: ${prompt}.`, soundPalette: ['soft keys', 'deep bass', 'dry drums'], lyricSeed: 'The city is loud, but one thought cuts through.', arrangement: '8-bar intro → hook → verse with fewer layers → bigger final hook.' },
    { title: 'Broken Signal', style: 'Left-field electronic', bpm: Math.max(40, tempoHint - 6), key: 'D minor', groove: 'Use a syncopated kick and a repeated two-note motif; leave a beat of silence before the hook.', soundPalette: ['detuned pluck', 'filtered noise', 'round sub'], lyricSeed: 'A message arrives after you stop waiting.', arrangement: 'Intro texture → beat drop → stripped bridge → full return.' },
    { title: 'Last Train Home', style: 'Atmospheric R&B', bpm: Math.min(240, tempoHint + 4), key: 'F major', groove: 'Half-time drums, warm chords, and a melody that rises on the last line.', soundPalette: ['warm pad', 'rim click', 'vocal chop'], lyricSeed: 'You know the route by heart, but tonight feels different.', arrangement: 'Hook first → short verse → hook variation → quiet outro.' }
  ];
  renderIdeas(ideas);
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
  renderLesson({ title: `${topic} // quick lesson`, ...quickLessons[topic] });
  setModuleStatus(ui.lessonStatus, 'Quick lesson loaded offline. No API request was made.');
}

function renderLyrics(lyrics) {
  currentLyrics = lyrics;
  ui.lyricsOutput.className = 'module-output lyrics-card';
  ui.lyricsOutput.replaceChildren();
  addTextElement(ui.lyricsOutput, 'span', 'idea-index', 'DRAFT // MADE TO BE EDITED');
  addTextElement(ui.lyricsOutput, 'h3', '', lyrics.title);
  const sections = [['HOOK', lyrics.hook], ['VERSE 01', lyrics.verse1], ['VERSE 02', lyrics.verse2], ['BRIDGE', lyrics.bridge]];
  for (const [heading, lines] of sections) {
    if (!lines?.length) continue;
    const section = document.createElement('section');
    section.className = 'lyric-section';
    addTextElement(section, 'h4', '', heading);
    const verse = document.createElement('div');
    verse.className = 'lyric-lines';
    lines.forEach(line => addTextElement(verse, 'p', '', line));
    section.append(verse);
    ui.lyricsOutput.append(section);
  }
  if (lyrics.writerNotes?.length) {
    const note = document.createElement('div');
    note.className = 'writer-notes';
    addTextElement(note, 'strong', '', 'WRITER’S ROOM');
    const list = document.createElement('ul');
    lyrics.writerNotes.forEach(item => addTextElement(list, 'li', '', item));
    note.append(list);
    ui.lyricsOutput.append(note);
  }
  ui.copyLyrics.disabled = false;
}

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
    const result = await requestAiModule('/api/lyrics', {
      theme,
      style: ui.lyricsStyle.value,
      mood: ui.lyricsMood.value,
      language: ui.lyricsLanguage.value.trim() || 'English',
      structure: ui.lyricsStructure.value
    });
    renderLyrics(result.lyrics);
    setModuleStatus(ui.lyricsStatus, 'Draft ready. Rewrite any line so it sounds like you.');
  } catch (error) {
    setModuleStatus(ui.lyricsStatus, error.message || 'The lyric writer could not respond.', 'error');
  } finally {
    button.disabled = false;
  }
}

function lyricsAsText() {
  if (!currentLyrics) return '';
  const sections = [['HOOK', currentLyrics.hook], ['VERSE 1', currentLyrics.verse1], ['VERSE 2', currentLyrics.verse2], ['BRIDGE', currentLyrics.bridge]];
  return `${currentLyrics.title}\n\n${sections.filter(([, lines]) => lines?.length).map(([name, lines]) => `${name}\n${lines.join('\n')}`).join('\n\n')}\n\nWRITER NOTES\n${(currentLyrics.writerNotes || []).join('\n')}`.trim();
}

async function copyLyrics() {
  if (!currentLyrics) return;
  try {
    await navigator.clipboard.writeText(lyricsAsText());
    setModuleStatus(ui.lyricsStatus, 'Lyrics copied to clipboard.');
  } catch {
    setModuleStatus(ui.lyricsStatus, 'Clipboard access was blocked by the browser. Select and copy the lyric text.', 'error');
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
  ui.exportBlueprint.disabled = false;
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

function generateOfflineBlueprint() {
  const isEffect = ui.pluginKind.value === 'Effect';
  const isDrum = ui.pluginKind.value === 'Drum tool';
  const use = ui.pluginUse.value;
  const brief = ui.pluginBrief.value.trim();
  renderBlueprint({
    name: brief ? `${use} ${isEffect ? 'Effect' : isDrum ? 'Kit' : 'Synth'} Concept` : `Starter ${use} ${isEffect ? 'Effect' : 'Synth'}`,
    kind: isEffect ? 'Effect' : isDrum ? 'Drum tool' : 'Instrument / synth',
    description: brief || `A practical starter design for a ${use.toLowerCase()} sound using stock FL Studio tools.`,
    useCase: `Create a focused ${use.toLowerCase()} part that fits your beat without crowding the other tracks.`,
    controls: isEffect ? [
      { name: 'Drive', purpose: 'Sets saturation or effect intensity.', startingPoint: 'Start low; raise until the tone changes, then back off.' },
      { name: 'Tone', purpose: 'Moves the sound from dark to bright.', startingPoint: 'Center position, then compare in the full mix.' },
      { name: 'Mix', purpose: 'Balances processed and dry sound.', startingPoint: 'Start near 20%; increase only if the effect stays clear.' }
    ] : [
      { name: 'Tune', purpose: 'Sets the oscillator or sample pitch.', startingPoint: 'Tune to the project key and check against the bass.' },
      { name: 'Shape', purpose: 'Changes the attack and decay character.', startingPoint: 'Short for plucks; slower attack and longer release for pads.' },
      { name: 'Motion', purpose: 'Adds filter movement or modulation.', startingPoint: 'Use a slow, shallow movement to keep it musical.' }
    ],
    signalFlow: isEffect ? ['Input trim → tone filter → saturation / texture → output level'] : ['Oscillator or samples → filter / tone → envelope → optional space effect'],
    stockPlugins: isEffect ? ['Fruity Parametric EQ 2', 'Fruity Reeverb 2', 'Fruity Soft Clipper'] : ['FLEX', '3x Osc', 'FPC'],
    flStudioBuildSteps: [
      `Load the stock sound source that best matches the ${use.toLowerCase()} role.`,
      'Add the suggested effects in order, then level-match before comparing.',
      'Save a user preset in FL Studio and name it after the sound you designed.'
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

function renderProject(value) {
  ui.title.textContent = value.title || 'Untitled idea';
  ui.summary.textContent = value.summary || 'Arrangement generated. Make it yours in the Piano Roll.';
  ui.meter.textContent = `${value.bars} bars / 4⁄4`;
  ui.tempo.textContent = `${value.bpm} BPM`;
  ui.progression.replaceChildren();
  if (Array.isArray(value.chordProgression) && value.chordProgression.length) {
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

  ui.arrangement.className = 'arrangement';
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
    strong.textContent = track.name || roleLabels[track.role] || 'Track';
    const role = document.createElement('span');
    role.textContent = roleLabels[track.role] || track.role;
    name.append(strong, role);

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
      const width = Math.min(100 - left, Math.max(.5, (note.durationBeats / totalBeats) * 100));
      const top = 7 + ((maxPitch - note.pitch) / span) * 38;
      block.style.left = `${left}%`;
      block.style.width = `${width}%`;
      block.style.top = `${top}px`;
      block.title = `${midiName(note.pitch)} · beat ${note.startBeat.toFixed(2)} · ${note.durationBeats.toFixed(2)} beats`;
      lane.append(block);
    }
    row.append(name, lane);
    ui.arrangement.append(row);
  }

  ui.trackCount.textContent = `${value.tracks.length} tracks · ${totalNotes} notes`;
  ui.preview.disabled = totalNotes === 0;
  ui.exportMidi.disabled = totalNotes === 0;
  ui.saveProject.disabled = false;
  ui.stopPreview.disabled = true;
}

function midiName(note) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[note % 12]}${Math.floor(note / 12) - 1}`;
}

function midiToFrequency(note) {
  return 440 * (2 ** ((note - 69) / 12));
}

function stopPreview() {
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = null;
  const now = audioContext?.currentTime ?? 0;
  for (const voice of activeVoices) {
    try {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, .025);
      voice.oscillator.stop(now + .12);
    } catch { /* Voice already ended. */ }
  }
  activeVoices = [];
  ui.stopPreview.disabled = true;
  ui.preview.disabled = !project || !project.tracks.some(track => track.notes.length);
}

async function playPreview() {
  if (!project) return;
  stopPreview();
  const AudioContextType = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextType) {
    setStatus('Audio preview is not supported in this browser. You can still export MIDI.', 'error');
    return;
  }
  audioContext ||= new AudioContextType();
  await audioContext.resume();
  const startAt = audioContext.currentTime + .08;
  const beatSeconds = 60 / project.bpm;

  for (const track of project.tracks) {
    for (const note of track.notes) {
      const start = startAt + note.startBeat * beatSeconds;
      const duration = Math.max(.06, note.durationBeats * beatSeconds);
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = track.role === 'bass' ? 'triangle' : (track.role === 'drums' ? 'square' : 'sine');
      oscillator.frequency.setValueAtTime(midiToFrequency(note.pitch), start);
      const volume = Math.min(.12, .055 * (note.velocity / 100) / Math.sqrt(Math.max(1, track.notes.length / 8)));
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + .012);
      gain.gain.setValueAtTime(volume, Math.max(start + .013, start + duration - .04));
      gain.gain.linearRampToValueAtTime(0, start + duration);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + duration + .025);
      activeVoices.push({ oscillator, gain });
    }
  }

  const totalSeconds = project.bars * 4 * beatSeconds;
  ui.preview.disabled = true;
  ui.stopPreview.disabled = false;
  setStatus('Preview playing. This is a simple guide sound; your FL instruments make the final tone.', 'ready');
  previewTimer = setTimeout(() => {
    activeVoices = [];
    ui.stopPreview.disabled = true;
    ui.preview.disabled = false;
  }, totalSeconds * 1000 + 250);
}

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
  const data = { app: 'Beat Buddy', formatVersion: 1, arrangement: project };
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${safeTitle}.beatbuddy.json`);
  setStatus('Project saved without your API key.', 'ready');
}

async function openProject(file) {
  try {
    const value = JSON.parse(await file.text());
    project = sanitiseProject(value);
    ui.bpm.value = String(project.bpm);
    ui.key.value = project.key;
    ui.scale.value = project.scale;
    ui.bars.value = String(project.bars);
    ui.swing.value = String(project.swing);
    byId('swing-value').textContent = `${project.swing}%`;
    renderProject(project);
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
  setStatus(`Opened from the FL//AI plug-in at ${Math.round(bridgeTempo)} BPM.`, 'ready');
}

document.querySelectorAll('.track-chip input').forEach(input => {
  input.addEventListener('change', () => input.closest('.track-chip').classList.toggle('selected', input.checked));
});
document.querySelectorAll('.tool-tab').forEach(button => button.addEventListener('click', () => activateWorkspace(button.dataset.workspace)));
ui.generate.addEventListener('click', generateArrangement);
ui.offlineGenerate.addEventListener('click', createOfflineSketch);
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
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendProducerMessage();
  }
});
ui.chatClear.addEventListener('click', resetProducerChat);
document.querySelectorAll('[data-chat-prompt]').forEach(button => button.addEventListener('click', () => {
  ui.chatInput.value = button.dataset.chatPrompt || '';
  ui.chatCount.textContent = ui.chatInput.value.length + ' / 1600';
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
  const showing = ui.apiKey.type === 'text';
  ui.apiKey.type = showing ? 'password' : 'text';
  event.currentTarget.setAttribute('aria-label', showing ? 'Show API key' : 'Hide API key');
});

window.addEventListener('beforeunload', stopPreview);
