// Shared by the settings panel and server. Only Custom takes a URL from the form.
export const providers = {
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  anthropic: { name: 'Anthropic · Claude', base: 'https://api.anthropic.com/v1' },
  gemini: { name: 'Google · Gemini', base: 'https://generativelanguage.googleapis.com/v1beta' },
  deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com' },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1' },
  groq: { name: 'Groq', base: 'https://api.groq.com/openai/v1' },
  mistral: { name: 'Mistral', base: 'https://api.mistral.ai/v1' },
  ollama: { name: 'Ollama · local', base: 'http://127.0.0.1:11434/v1', optionalKey: true },
  lmstudio: { name: 'LM Studio · local', base: 'http://127.0.0.1:1234/v1', optionalKey: true },
  custom: { name: 'Custom · OpenAI compatible', optionalKey: true }
};

// Shared by the confirmation dialog and the server. These are output caps,
// never estimates of the total price or the number of input tokens.
export const dailyLimits = [0, 5, 10, 20, 50];
export const routerRates = {
  free: { prompt: 0, completion: 0, request: 0 },
  economy: { prompt: 1, completion: 4, request: 0 },
  standard: { prompt: 3, completion: 12, request: 0 }
};

export function requestPlan(route, input = {}) {
  const bars = Math.max(1, Math.min(8, Math.round(Number(input.bars) || 4)));
  const tracks = Math.max(1, Math.min(4, input.trackTypes?.length || 4));
  const notes = Math.min(140, bars * (10 + 7 * tracks));
  const plans = {
    models: ['Refresh model list', 0],
    test: ['Test connection', 32],
    generate: ['Generate beat', Math.min(5000, 500 + 33 * notes)],
    coach: ['Mix advice', 800 + 450 * tracks],
    ideas: ['Idea directions', 1400],
    learn: ['Music lesson', 1300],
    lyrics: ['Lyrics draft', input.structure === 'Hook ideas only' ? 700 : 2200],
    plugin: ['Plug-in blueprint', 1800],
    chat: ['Producer chat', 480]
  };
  if (!Object.hasOwn(plans, route)) throw new Error('Unknown AI action.');
  const [label, tokens] = plans[route];
  return { label, tokens, notes };
}
