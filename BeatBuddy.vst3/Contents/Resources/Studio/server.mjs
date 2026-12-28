import { makeBudget, BudgetError } from './budget.mjs';
import { requestPlan } from './public/providers.mjs';
import { homedir } from 'node:os';
import { randomBytes, createHash } from 'node:crypto';
import { connection, complete, listModels, testConnection } from './ai-client.mjs';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('.', import.meta.url));
const publicRoot = join(root, 'public');
// Keep a stable local port so the in-DAW plug-in can open the companion console.
// Explicit PORT=0 lets tests use a free port alongside a running companion.
const port = process.argv.includes('--instrument') || process.env.PORT === '0' ? 0 : Number(process.env.PORT) || 47173;
// Per-process browser request marker. Local clients can fetch the page too.
const studioSession = randomBytes(32).toString('hex');
let activeRequests = 0;
const budget = makeBudget();
let sending = false;
const maxRequestBytes = 128 * 1024;
const allowedRoles = new Set(['melody', 'chords', 'bass', 'drums', 'arp', 'pad']);
const stockPlugins = [
  'FLEX', '3x Osc', 'FL Keys', 'FPC', 'Channel Rack samples',
  'Fruity Parametric EQ 2', 'Fruity Reeverb 2', 'Fruity Delay 3', 'Fruity Soft Clipper'
];
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8'
};

const noteSchema = {
  type: 'object',
  properties: {
    pitch: { type: 'integer', minimum: 0, maximum: 127 },
    startBeat: { type: 'number', minimum: 0, maximum: 31.95 },
    durationBeats: { type: 'number', minimum: 0.05, maximum: 8 },
    velocity: { type: 'integer', minimum: 1, maximum: 127 }
  },
  required: ['pitch', 'startBeat', 'durationBeats', 'velocity'],
  additionalProperties: false
};

const arrangementSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    chordProgression: { type: 'array', items: { type: 'string' } },
    tracks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          role: { type: 'string', enum: [...allowedRoles] },
          name: { type: 'string' },
          notes: { type: 'array', items: noteSchema }
        },
        required: ['role', 'name', 'notes'],
        additionalProperties: false
      }
    }
  },
  required: ['title', 'summary', 'chordProgression', 'tracks'],
  additionalProperties: false
};

const coachSchema = {
  type: 'object',
  properties: {
    recommendedBpm: { type: 'integer', minimum: 40, maximum: 240 },
    bpmMin: { type: 'integer', minimum: 40, maximum: 240 },
    bpmMax: { type: 'integer', minimum: 40, maximum: 240 },
    feel: { type: 'string' },
    reason: { type: 'string' },
    suggestedSwing: { type: 'integer', minimum: 0, maximum: 75 },
    chains: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          role: { type: 'string', enum: [...allowedRoles] },
          trackName: { type: 'string' },
          plugins: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', enum: stockPlugins },
                kind: { type: 'string', enum: ['instrument', 'effect'] },
                purpose: { type: 'string' },
                startingSettings: { type: 'string' }
              },
              required: ['name', 'kind', 'purpose', 'startingSettings'],
              additionalProperties: false
            }
          }
        },
        required: ['role', 'trackName', 'plugins'],
        additionalProperties: false
      }
    }
  },
  required: ['recommendedBpm', 'bpmMin', 'bpmMax', 'feel', 'reason', 'suggestedSwing', 'chains'],
  additionalProperties: false
};

const ideasSchema = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          style: { type: 'string' },
          bpm: { type: 'integer', minimum: 40, maximum: 240 },
          key: { type: 'string' },
          groove: { type: 'string' },
          soundPalette: { type: 'array', items: { type: 'string' } },
          lyricSeed: { type: 'string' },
          arrangement: { type: 'string' }
        },
        required: ['title', 'style', 'bpm', 'key', 'groove', 'soundPalette', 'lyricSeed', 'arrangement'],
        additionalProperties: false
      }
    }
  },
  required: ['ideas'],
  additionalProperties: false
};

const lessonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    concept: { type: 'string' },
    explanation: { type: 'string' },
    steps: { type: 'array', items: { type: 'string' } },
    exercise: { type: 'string' },
    selfCheck: { type: 'string' },
    answer: { type: 'string' }
  },
  required: ['title', 'concept', 'explanation', 'steps', 'exercise', 'selfCheck', 'answer'],
  additionalProperties: false
};

const lyricsSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    hook: { type: 'array', items: { type: 'string' } },
    verse1: { type: 'array', items: { type: 'string' } },
    verse2: { type: 'array', items: { type: 'string' } },
    bridge: { type: 'array', items: { type: 'string' } },
    writerNotes: { type: 'array', items: { type: 'string' } }
  },
  required: ['title', 'hook', 'verse1', 'verse2', 'bridge', 'writerNotes'],
  additionalProperties: false
};

const pluginSchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    kind: { type: 'string', enum: ['Instrument / synth', 'Effect', 'Drum tool'] },
    description: { type: 'string' },
    useCase: { type: 'string' },
    controls: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          purpose: { type: 'string' },
          startingPoint: { type: 'string' }
        },
        required: ['name', 'purpose', 'startingPoint'],
        additionalProperties: false
      }
    },
    signalFlow: { type: 'array', items: { type: 'string' } },
    flStudioBuildSteps: { type: 'array', items: { type: 'string' } },
    stockPlugins: { type: 'array', items: { type: 'string', enum: stockPlugins } },
    difficulty: { type: 'string', enum: ['Beginner', 'Intermediate', 'Advanced'] }
  },
  required: ['name', 'kind', 'description', 'useCase', 'controls', 'signalFlow', 'flStudioBuildSteps', 'stockPlugins', 'difficulty'],
  additionalProperties: false
};

function sendJson(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(JSON.stringify(value));
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let tooLarge = false;
    request.on('data', chunk => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > maxRequestBytes) {
        tooLarge = true;
        chunks.length = 0;
        const error = new Error('Request is too large. Shorten the music request and try again.');
        error.status = 413;
        reject(error);
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (tooLarge) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Request data was not valid JSON.'));
      }
    });
    request.on('error', reject);
  });
}

function normaliseArrangement(value, settings) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.tracks)) {
    throw new Error('The model returned an incomplete arrangement. Please try again.');
  }

  const selected = new Set(settings.trackTypes);
  const maxBeat = settings.bars * 4;
  let totalNotes = 0;
  const tracks = [];

  for (const candidate of value.tracks.slice(0, 6)) {
    if (!candidate || !allowedRoles.has(candidate.role) || !selected.has(candidate.role)) continue;
    const notes = [];
    for (const raw of (Array.isArray(candidate.notes) ? candidate.notes : []).slice(0, 96)) {
      const pitch = Number(raw?.pitch);
      const start = Number(raw?.startBeat);
      const duration = Number(raw?.durationBeats);
      const velocity = Number(raw?.velocity);
      if (![pitch, start, duration, velocity].every(Number.isFinite)) continue;
      const safeStart = Math.min(Math.max(start, 0), Math.max(0, maxBeat - 0.05));
      const safeDuration = Math.min(Math.max(duration, 0.05), 8, maxBeat - safeStart);
      if (safeDuration <= 0) continue;
      notes.push({
        pitch: Math.round(Math.min(Math.max(pitch, 0), 127)),
        startBeat: safeStart,
        durationBeats: safeDuration,
        velocity: Math.round(Math.min(Math.max(velocity, 1), 127))
      });
      totalNotes += 1;
      if (totalNotes >= 384) break;
    }
    tracks.push({
      role: candidate.role,
      name: String(candidate.name || candidate.role).slice(0, 50),
      notes
    });
    if (totalNotes >= 384) break;
  }

  if (tracks.length === 0 || totalNotes === 0) {
    throw new Error('No MIDI notes came back. Ask for a melody, chords, bass, or drums and try again.');
  }

  const progression = Array.isArray(value.chordProgression)
    ? value.chordProgression.slice(0, settings.bars).map(chord => String(chord).slice(0, 24))
    : [];

  return {
    title: String(value.title || 'New idea').slice(0, 80),
    summary: String(value.summary || '').slice(0, 600),
    chordProgression: progression,
    bars: settings.bars,
    bpm: settings.bpm,
    key: settings.key,
    scale: settings.scale,
    swing: settings.swing,
    tracks
  };
}

async function generate(body) {
  const client = connection(body);
  const { model } = client;
  const prompt = String(body.prompt ?? '').trim();
  const settings = {
    bpm: Math.round(Number(body.bpm)),
    bars: Math.round(Number(body.bars)),
    key: String(body.key ?? 'C'),
    scale: String(body.scale ?? 'minor'),
    swing: Math.round(Number(body.swing ?? 0)),
    trackTypes: Array.isArray(body.trackTypes) ? body.trackTypes.filter(role => allowedRoles.has(role)) : []
  };

  if (!prompt || prompt.length > 2000) throw new Error('Describe your idea in 1–2,000 characters.');
  if (!Number.isFinite(settings.bpm) || settings.bpm < 40 || settings.bpm > 240) throw new Error('Tempo must be from 40 to 240 BPM.');
  if (!Number.isFinite(settings.bars) || settings.bars < 1 || settings.bars > 8) throw new Error('Choose from 1 to 8 bars.');
  if (!Number.isFinite(settings.swing) || settings.swing < 0 || settings.swing > 75) throw new Error('Swing must be from 0 to 75%.');
  if (settings.trackTypes.length < 1) throw new Error('Choose at least one track type.');

  const payload = {
    model,
    store: false,
    max_output_tokens: requestPlan('generate', settings).tokens,
    instructions: [
      'You are Beat Buddy, a practical, encouraging music-production assistant for beginners.',
      'Create original MIDI arrangements for a DAW. Return concise production advice in summary and a useful chord progression.',
      `Create only these track roles: ${settings.trackTypes.join(', ')}.`,
      `Use ${settings.bars} bars of 4/4 at ${settings.bpm} BPM in ${settings.key} ${settings.scale}.`,
      `Target ${settings.swing}% swing. Use quarter-note beat positions starting at 0; every note must end within ${settings.bars * 4} beats.`,
      'For drums use General MIDI pitches: kick 36, snare 38, closed hi-hat 42, open hi-hat 46, clap 39, low tom 45.',
      `Use compact JSON with at most ${requestPlan('generate', settings).notes} notes total across all tracks. Omit input settings from the result.`,
      'Keep parts musically useful, varied, and editable. Return short track names and no lyrics.'
    ].join(' '),
    input: [{
      role: 'user',
      content: JSON.stringify({ ...settings, request: prompt })
    }],
    text: {
      format: {
        type: 'json_schema',
        name: 'beat_buddy_arrangement',
        strict: true,
        schema: arrangementSchema
      }
    }
  };

  return normaliseArrangement(await complete(client, payload), settings);
}

function normaliseCoach(value, settings) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.chains)) {
    throw new Error('The model returned incomplete BPM and plug-in advice. Please try again.');
  }
  const selected = new Set(settings.trackTypes);
  let recommendedBpm = Math.round(Number(value.recommendedBpm));
  if (!Number.isFinite(recommendedBpm)) recommendedBpm = settings.bpm;
  recommendedBpm = Math.min(240, Math.max(40, recommendedBpm));
  let bpmMin = Math.round(Number(value.bpmMin));
  let bpmMax = Math.round(Number(value.bpmMax));
  if (!Number.isFinite(bpmMin)) bpmMin = recommendedBpm - 4;
  if (!Number.isFinite(bpmMax)) bpmMax = recommendedBpm + 4;
  bpmMin = Math.min(recommendedBpm, Math.max(40, bpmMin));
  bpmMax = Math.max(recommendedBpm, Math.min(240, bpmMax));

  const chains = [];
  for (const candidate of value.chains.slice(0, 6)) {
    if (!candidate || !allowedRoles.has(candidate.role) || !selected.has(candidate.role)) continue;
    const plugins = [];
    for (const item of (Array.isArray(candidate.plugins) ? candidate.plugins : []).slice(0, 5)) {
      if (!item || !stockPlugins.includes(item.name) || !['instrument', 'effect'].includes(item.kind)) continue;
      plugins.push({
        name: item.name,
        kind: item.kind,
        purpose: String(item.purpose || '').slice(0, 220),
        startingSettings: String(item.startingSettings || '').slice(0, 240)
      });
    }
    chains.push({
      role: candidate.role,
      trackName: String(candidate.trackName || candidate.role).slice(0, 50),
      plugins
    });
  }
  if (chains.length === 0) throw new Error('No plug-in chains came back. Try again with at least one track selected.');

  const suggestedSwing = Math.round(Number(value.suggestedSwing));
  return {
    recommendedBpm,
    bpmMin,
    bpmMax,
    feel: String(value.feel || 'Balanced groove').slice(0, 120),
    reason: String(value.reason || '').slice(0, 500),
    suggestedSwing: Number.isFinite(suggestedSwing) ? Math.min(75, Math.max(0, suggestedSwing)) : settings.swing,
    chains,
    source: 'AI',
    key: settings.key,
    scale: settings.scale,
    prompt: settings.prompt.slice(0, 2000)
  };
}

async function recommend(body) {
  const client = connection(body);
  const { model } = client;
  const prompt = String(body.prompt ?? '').trim();
  const settings = {
    bpm: Math.round(Number(body.bpm)),
    swing: Math.round(Number(body.swing ?? 0)),
    key: String(body.key ?? 'C'),
    scale: String(body.scale ?? 'minor'),
    trackTypes: Array.isArray(body.trackTypes) ? [...new Set(body.trackTypes.filter(role => allowedRoles.has(role)))] : [],
    prompt
  };

  if (!prompt || prompt.length > 2000) throw new Error('Describe the sound you want in 1–2,000 characters.');
  if (!Number.isFinite(settings.bpm) || settings.bpm < 40 || settings.bpm > 240) throw new Error('Tempo must be from 40 to 240 BPM.');
  if (!Number.isFinite(settings.swing) || settings.swing < 0 || settings.swing > 75) throw new Error('Swing must be from 0 to 75%.');
  if (settings.trackTypes.length < 1) throw new Error('Choose at least one track type.');

  const payload = {
    model,
    store: false,
    max_output_tokens: requestPlan('coach', body).tokens,
    instructions: [
      'You are Beat Buddy, a practical FL Studio production coach for beginners.',
      'Recommend one usable project tempo, a narrow BPM range, and starting swing for the described style and mood.',
      `The user's current tempo is ${settings.bpm} BPM, key is ${settings.key} ${settings.scale}, and swing is ${settings.swing}%.`,
      `Build one signal chain for each selected track role: ${settings.trackTypes.join(', ')}.`,
      `Use only these actual FL Studio instrument/sample sources and effects: ${stockPlugins.join(', ')}.`,
      'Put the instrument/sample source first, then effects in a sensible order. Explain why each item fits and give safe, musical starting points rather than pretending settings are exact presets.',
      'Return original practical advice. Do not claim that you generated, installed, or compiled a native plug-in.'
    ].join(' '),
    input: [{
      role: 'user',
      content: JSON.stringify({ request: prompt, bpm: settings.bpm, key: settings.key, scale: settings.scale, swing: settings.swing, trackTypes: settings.trackTypes })
    }],
    text: {
      format: {
        type: 'json_schema',
        name: 'beat_buddy_bpm_plugin_coach',
        strict: true,
        schema: coachSchema
      }
    }
  };
  return normaliseCoach(await complete(client, payload), settings);
}

async function structuredAssistant(body, config) {
  const client = connection(body);
  const { model } = client;
  const payload = {
    model,
    store: false,
    max_output_tokens: config.maxOutputTokens,
    instructions: config.instructions,
    input: [{ role: 'user', content: JSON.stringify(config.input) }],
    text: {
      format: {
        type: 'json_schema',
        name: config.name,
        strict: true,
        schema: config.schema
      }
    }
  };
  return complete(client, payload);
}

function textList(value, count = 10, limit = 260) {
  return Array.isArray(value) ? value.slice(0, count).map(item => String(item ?? '').slice(0, limit)).filter(Boolean) : [];
}

async function generateIdeas(body) {
  const prompt = String(body.prompt ?? '').trim();
  if (!prompt || prompt.length > 700) throw new Error('Describe a mood, scene, or story in 1–700 characters.');
  const energy = String(body.energy ?? 'Mid energy').slice(0, 60);
  const vocal = String(body.vocal ?? 'Any').slice(0, 60);
  const value = await structuredAssistant(body, {
    name: 'beat_buddy_idea_directions', schema: ideasSchema, maxOutputTokens: requestPlan('ideas').tokens,
    instructions: 'You are a practical music co-writer. Create three distinct, usable, original music directions from the user’s mood or scene. Keep descriptions concise. Suggest BPM, key, groove, sound palette, a lyric seed, and arrangement direction. Use genre and musical traits only; do not imitate a named artist or existing song.',
    input: { scene: prompt, energy, vocal }
  });
  if (!Array.isArray(value.ideas) || !value.ideas.length) throw new Error('The idea generator returned no ideas. Please try again.');
  return { ideas: value.ideas.slice(0, 3).map(idea => ({
    title: String(idea.title || 'New direction').slice(0, 90),
    style: String(idea.style || '').slice(0, 100),
    bpm: Math.min(240, Math.max(40, Math.round(Number(idea.bpm) || 100))),
    key: String(idea.key || 'A minor').slice(0, 40),
    groove: String(idea.groove || '').slice(0, 240),
    soundPalette: textList(idea.soundPalette, 8, 100),
    lyricSeed: vocal === 'Instrumental' ? '' : String(idea.lyricSeed || '').slice(0, 240),
    arrangement: String(idea.arrangement || '').slice(0, 300)
  })) };
}

async function generateLesson(body) {
  const topic = String(body.topic ?? '').trim();
  if (!topic || topic.length > 120) throw new Error('Choose a music topic to learn.');
  const level = String(body.level ?? 'Beginner').slice(0, 30);
  const value = await structuredAssistant(body, {
    name: 'beat_buddy_music_lesson', schema: lessonSchema, maxOutputTokens: requestPlan('learn').tokens,
    instructions: 'You are a patient music teacher and FL Studio coach. Teach one practical music-production concept at the learner’s level. Use plain language, short numbered actions that can be tried in a DAW, and a small exercise. Include a self-check question and its answer. Avoid jargon or explain it briefly.',
    input: { topic, level }
  });
  return {
    title: String(value.title || topic).slice(0, 100),
    concept: String(value.concept || '').slice(0, 180),
    explanation: String(value.explanation || '').slice(0, 900),
    steps: textList(value.steps, 8, 260),
    exercise: String(value.exercise || '').slice(0, 450),
    selfCheck: String(value.selfCheck || '').slice(0, 240),
    answer: String(value.answer || '').slice(0, 300)
  };
}

async function generateLyrics(body) {
  const theme = String(body.theme ?? '').trim();
  if (!theme || theme.length > 1000) throw new Error('Describe your song theme in 1–1,000 characters.');
  const style = String(body.style ?? 'Choose for me').slice(0, 60);
  const mood = String(body.mood ?? 'Reflective').slice(0, 60);
  const language = String(body.language ?? 'English').trim().slice(0, 60) || 'English';
  const structure = String(body.structure ?? 'Hook + 2 verses').slice(0, 60);
  const value = await structuredAssistant(body, {
    name: 'beat_buddy_original_lyrics', schema: lyricsSchema, maxOutputTokens: requestPlan('lyrics', body).tokens,
    instructions: 'You are a songwriting partner. Write fresh, original lyrics from the user’s own theme, mood, genre, language, and requested structure. Do not copy or continue existing lyrics, and do not imitate a named artist. Make lines singable, use concrete images, avoid clichés when possible, and leave room for the user to personalize. Return short line arrays. Use empty arrays for sections not requested.',
    input: { theme, style, mood, language, structure }
  });
  return {
    title: String(value.title || 'Untitled song').slice(0, 100),
    hook: textList(value.hook, 12, 220),
    verse1: textList(value.verse1, 20, 220),
    verse2: textList(value.verse2, 20, 220),
    bridge: textList(value.bridge, 12, 220),
    writerNotes: textList(value.writerNotes, 6, 260)
  };
}

async function forgePlugin(body) {
  const brief = String(body.brief ?? '').trim();
  if (!brief || brief.length > 1000) throw new Error('Describe the sound you want in 1–1,000 characters.');
  const kind = String(body.kind ?? 'Instrument / synth').slice(0, 60);
  const use = String(body.use ?? 'Lead').slice(0, 60);
  const value = await structuredAssistant(body, {
    name: 'beat_buddy_plugin_blueprint', schema: pluginSchema, maxOutputTokens: requestPlan('plugin').tokens,
    instructions: `You are a sound designer who teaches FL Studio users how to build a plug-in concept from stock tools. Make a practical, original blueprint for the requested ${kind} used for ${use}. Choose stock plug-ins only from this list: ${stockPlugins.join(', ')}. Give a clear control panel idea, signal order, and steps a user can follow. Never claim a binary plug-in was created, compiled, or installed; this output is a design blueprint, not a VST.`,
    input: { soundBrief: brief, pluginType: kind, use }
  });
  return {
    name: String(value.name || 'Custom Sound').slice(0, 80),
    kind: ['Instrument / synth', 'Effect', 'Drum tool'].includes(value.kind) ? value.kind : kind,
    description: String(value.description || '').slice(0, 600),
    useCase: String(value.useCase || '').slice(0, 300),
    controls: (Array.isArray(value.controls) ? value.controls : []).slice(0, 10).map(control => ({
      name: String(control.name || '').slice(0, 60),
      purpose: String(control.purpose || '').slice(0, 180),
      startingPoint: String(control.startingPoint || '').slice(0, 180)
    })),
    signalFlow: textList(value.signalFlow, 8, 220),
    flStudioBuildSteps: textList(value.flStudioBuildSteps, 10, 260),
    stockPlugins: textList(value.stockPlugins, 8, 80).filter(name => stockPlugins.includes(name)),
    difficulty: ['Beginner', 'Intermediate', 'Advanced'].includes(value.difficulty) ? value.difficulty : 'Beginner',
    deliverable: 'Blueprint only. This app does not compile or install a VST plug-in.'
  };
}

async function chatWithProducer(body) {
  const client = connection(body);
  const { model } = client;
  if (!Array.isArray(body.messages)) throw new Error('Write a message to start the producer chat.');

  const messages = body.messages.slice(-5).map(item => {
    const role = item?.role === 'assistant' ? 'assistant' : item?.role === 'user' ? 'user' : '';
    const content = String(item?.content ?? '').trim();
    if (!role || !content || content.length > (role === 'assistant' ? 6000 : 1600)) return null;
    return { role, content };
  }).filter(Boolean);
  while (messages[0]?.role === 'assistant') messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    throw new Error('Send a message to start or continue the chat.');
  }

  // Keep the latest question intact. Drop complete older turns first.
  while (messages.length > 1 && messages.reduce((sum, m) => sum + m.content.length, 0) > 4000) {
    messages.shift();
    while (messages[0]?.role === 'assistant') messages.shift();
  }
  const bpmValue = Number(body.context?.bpm);
  const bpm = Number.isFinite(bpmValue) ? Math.min(240, Math.max(40, Math.round(bpmValue))) : 120;
  const key = String(body.context?.key ?? 'C').slice(0, 4);
  const scale = String(body.context?.scale ?? 'Minor').slice(0, 20);
  const reply = await complete(client, {
    model,
    store: false,
    instructions: 'You are Beat Buddy, a friendly, sharp studio-side co-pilot. Speak directly and naturally, like a helpful producer chatting in the studio. Help with beatmaking, BPM, drum grooves, chords, arranging, sound selection, mixing basics, original lyric ideas, and concrete FL Studio steps. Be encouraging without empty praise. Give actionable answers with examples; keep simple questions concise and explain beginner concepts in plain language. The current Beat Lab settings are ' + bpm + ' BPM, ' + key + ' ' + scale + '; treat them as useful context, not as the user’s entire FL Studio project. You cannot see, hear, or control FL Studio or the user’s project. Never claim that you read project audio, changed FL Studio, or created/installed a compiled plug-in. For lyric requests, create original material and do not imitate a named artist; describe broad musical traits instead.',
    input: messages.map(item => ({ role: item.role, content: item.content })),
    max_output_tokens: requestPlan('chat').tokens
  });
  return { reply: reply.slice(0, 6000) };
}

async function serveStatic(request, response, pathname) {
  const allowedFiles = new Map([
    ['/', 'index.html'],
    ['/essentials.json','essentials.json'],
    ['/index.html', 'index.html'],
    ['/styles.css', 'styles.css'],
    ['/app.js', 'app.js'],
    ['/breaks.mjs', 'breaks.mjs'],
    ['/kits.mjs', 'kits.mjs'],
    ['/pack-ui.mjs', 'pack-ui.mjs'],
    ['/sleeve.css', 'sleeve.css'],
    ['/workshops.mjs', 'workshops.mjs'],
    ['/providers.mjs', 'providers.mjs'],
    ['/audio-engine.mjs', 'audio-engine.mjs'],
    ['/editor.mjs', 'editor.mjs'],
    ['/song.mjs', 'song.mjs'],
    ['/wav.mjs', 'wav.mjs'],
    ...['tones','sampler','library'].map(name=>['/'+name+'.mjs',name+'.mjs']),
    ['/host.mjs', 'host.mjs'],
    ['/music-core.mjs', 'music-core.mjs']
  ]);
  const fileName = allowedFiles.get(pathname);
  if (!fileName) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end('Not found');
    return;
  }

  try {
    const filePath = join(publicRoot, fileName);
    const data = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': mimeTypes[extname(filePath)],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    });
    response.end(fileName === 'index.html'
      ? data.toString('utf8').replace('<head>', '<head><meta name="studio-session" content="' + studioSession + '">')
      : data);
  } catch (error) {
    console.error(`Could not serve ${fileName}: ${error?.message || 'unknown file error'}`);
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end('Could not load the app files. Re-extract the download and try again.');
  }
}

// User-triggered downloads are restricted to these immutable, hash-pinned assets.
const packHashes={
  "Breakbeat": "d9b0f454bbdaba062127ac84f6967292cb28eeb5dd4182746457dc7e4fca09c6",
  "Underground": "ea193d760f7fd63491418e4f0d41d30fa1b1cc1adaa8ead00d95ce36d7b3713b",
  "After-Hours": "ec29b0eeed4f2bb76deaeaf313fe94e4911bcb4514d373821fac773b21705fe5",
  "Dreamscape": "7bc527bc249e7e420c2e6e13c41725e1a3a927e269857541de73bb8a424c3c4a",
  "Organic": "87147cd46975244f630b4d6d241d9949c896477ac81b58e3f4c27c2c487bd4c0"
};
const packFolder=join(homedir(),'.beat-buddy','sounds');
async function soundPack({name,download}){
  if(typeof name!=='string'||!Object.hasOwn(packHashes,name))throw Error('Choose a listed pack.');
  const file='Beat-Buddy-v1.5.0-'+name+'.bbpack.json';
  const path=join(packFolder,file);
  let bytes;
  try {bytes=await readFile(path);}catch(error){if(error.code!=='ENOENT')throw Error('Cannot read the local sound library.');}
  const valid=data=>data && createHash('sha256').update(data).digest('hex')===packHashes[name];
  if(!valid(bytes)){
    if(download!==true)return {installed:false};
    const url='https://github.com/6Garlido9/FL-AI-Beta/releases/download/v1.5.0/'+file;
    const signal=AbortSignal.timeout(45000);
    let response=await fetch(url,{signal,redirect:'manual'});
    if(response.status===302){
      const target=new URL(response.headers.get('location'));
      if(target.origin!=='https://release-assets.githubusercontent.com')throw Error('Unexpected download destination.');
      response=await fetch(target,{signal,redirect:'error'});
    }
    if(!response.ok)throw Error('Download unavailable. Import the .bbpack.json file from the GitHub release instead.');
    const chunks=[];
    let size=0;
    for await(const part of response.body){
      if((size+=part.length)>6000000)throw Error('Sound pack too large.');
      chunks.push(part);
    }
    bytes=Buffer.concat(chunks);
    if(!valid(bytes))throw Error('Sound pack verification failed.');
    await mkdir(packFolder,{recursive:true});
    await writeFile(path,bytes,{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e;});
  }
  return {installed:true,pack:JSON.parse(bytes)};
}

const server = createServer({
  headersTimeout: 10000, requestTimeout: 30000, keepAliveTimeout: 5000,
  maxHeaderSize: 16384, connectionsCheckingInterval: 5000
}, async (request, response) => {
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  const address = server.address();
  const origin = `http://127.0.0.1:${address.port}`;
  const allowedOrigins = new Set([origin, `http://localhost:${address.port}`]);
  const host = request.headers.host;
  if (host !== `127.0.0.1:${address.port}` && host !== `localhost:${address.port}`) {
    response.writeHead(421);
    response.end();
    return;
  }

  let url;
  try {
    url = new URL(request.url ?? '/', origin);
    if (url.origin !== origin || !request.url.startsWith('/')) throw new Error();
  } catch {
    sendJson(response, 400, { error: 'Invalid local request.' });
    return;
  }
  const assistantRoutes = ['/api/sounds', '/api/budget', '/api/generate', '/api/coach', '/api/ideas', '/api/learn', '/api/lyrics', '/api/plugin', '/api/chat', '/api/models', '/api/test'];
  if (request.method === 'POST' && assistantRoutes.includes(url.pathname)) {
    if (!allowedOrigins.has(request.headers.origin) || request.headers.origin !== 'http://' + host) {
      sendJson(response, 403, { error: 'Request origin was rejected.' });
      return;
    }
    if (request.headers['x-beat-buddy-session'] !== studioSession) {
      sendJson(response, 403, { error: 'Studio session changed. Save your project and reopen Beat Buddy.' });
      return;
    }
    if (String(request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') {
      sendJson(response, 415, { error: 'Send JSON data.' });
      return;
    }

    if (Number(request.headers['content-length']) > maxRequestBytes) {
      response.setHeader('Connection', 'close');
      sendJson(response, 413, { error: 'Request is too large.' });
      return;
    }
    if (activeRequests >= 4) {
      sendJson(response, 429, { error: 'Studio is busy. Wait for a request to finish.' });
      return;
    }
    activeRequests++;
    let reserved = false;
    try {
      const body = await readJsonBody(request);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected a JSON object.');
      if (url.pathname === '/api/sounds') {
        sendJson(response,200,await soundPack(body));
        return;
      }
      if (url.pathname === '/api/budget') {
        const usage = Object.hasOwn(body, 'limit') ? budget.setLimit(body.limit) : budget.status();
        sendJson(response, 200, usage);
        return;
      }
      Object.defineProperty(body, 'beforeSend', { value: () => {
        if (sending || reserved) throw new BudgetError('A provider request is already in progress. Wait for it to finish.');
        if (response.destroyed || request.aborted) throw new BudgetError('Request cancelled.');
        budget.reserve();
        sending = reserved = true;
      } });
      if (url.pathname === '/api/models') {
        sendJson(response, 200, await listModels(body));
      } else if (url.pathname === '/api/test') {
        sendJson(response, 200, await testConnection(body));
      } else if (url.pathname === '/api/coach') {
        const recommendation = await recommend(body);
        sendJson(response, 200, { recommendation });
      } else if (url.pathname === '/api/ideas') {
        sendJson(response, 200, { ...await generateIdeas(body) });
      } else if (url.pathname === '/api/learn') {
        sendJson(response, 200, { lesson: await generateLesson(body) });
      } else if (url.pathname === '/api/lyrics') {
        sendJson(response, 200, { lyrics: await generateLyrics(body) });
      } else if (url.pathname === '/api/plugin') {
        sendJson(response, 200, { blueprint: await forgePlugin(body) });
      } else if (url.pathname === '/api/chat') {
        sendJson(response, 200, await chatWithProducer(body));
      } else {
        const arrangement = await generate(body);
        sendJson(response, 200, { arrangement });
      }
    } catch (error) {
      const message = error instanceof TypeError || error instanceof RangeError ?
        'Check the request and model format.' : error?.message || 'The request could not be completed.';
      sendJson(response, error instanceof BudgetError ? 429 : error?.status === 413 ? 413 : 400, { error: message });
    } finally {
      if (reserved) sending = false;
      activeRequests--;
    }
    return;
  }

  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET, POST' });
    response.end();
    return;
  }

  await serveStatic(request, response, url.pathname);
});

server.listen(port, '127.0.0.1', () => {
  const address = server.address();
  const appUrl = `http://127.0.0.1:${address.port}/`;
  console.log(`Beat Buddy is running at ${appUrl}`);
  console.log('This local window must stay open while you use the app. Press Ctrl+C to stop.');

  if (process.platform === 'darwin' && !process.argv.includes('--no-browser') && !process.argv.includes('--instrument')) {
    const opener = spawn('/usr/bin/open', [appUrl], { stdio: 'ignore' });
    opener.on('error', () => console.log('Open the link above in your browser.'));
    opener.unref();
  }
  if (!process.argv.includes('--no-browser') && process.platform === 'win32') {
    const opener = spawn('cmd.exe', ['/d', '/s', '/c', `start "" "${appUrl}"`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    opener.unref();
  }
});

process.on('SIGINT', () => server.close(() => process.exit(0)));
