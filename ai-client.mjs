import { providers, requestPlan, routerRates } from './public/providers.mjs';

function customBase(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Enter a valid API base URL including the version path.'); }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('Use HTTPS or local loopback HTTP without credentials, query or fragment.');
  }
  return url.href.replace(/\/+$/, '');
}

const validModel = id => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_./:+@-]{0,199}$/.test(id)
  && !id.split('/').some(part => !part || part === '.' || part === '..');

export function connection(body, listing = false) {
  const provider = body.provider ?? 'openai';
  if (typeof provider !== 'string' || !Object.hasOwn(providers, provider)) throw new Error('Unknown AI provider.');
  const config = providers[provider];
  const base = config.base || customBase(body.baseUrl);
  const apiKey = String(body.apiKey ?? '').trim();
  if ((!config.optionalKey && !apiKey) || /[^\x21-\x7e]/.test(apiKey) || apiKey.length > 4096) {
    throw new Error('Enter a valid API key for ' + config.name + '.');
  }
  const model = String(body.model ?? '').trim();
  if (!listing && !validModel(model)) throw new Error('Choose or type a model ID in Beat Lab.');
  const headers = { 'Content-Type': 'application/json' };
  if (provider === 'anthropic') {
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else if (provider === 'gemini') headers['x-goog-api-key'] = apiKey;
  else if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
  const rate = typeof body.routerRate === 'string' && Object.hasOwn(routerRates, body.routerRate) ? body.routerRate : 'economy';
  return { provider, base, headers, model, rate, beforeSend: body.beforeSend };
}

class ProviderResponseError extends Error {}

// Bound bytes after decompression, including providers without a Content-Length.
async function providerJson(response, maxBytes) {
  const tooLarge = new ProviderResponseError('Provider reply is too large. Try a smaller request.');
  if (Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw tooLarge;
  }
  if (!response.body) throw new ProviderResponseError('The provider returned an empty reply.');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw tooLarge;
    chunks.push(chunk);
  }
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProviderResponseError('The provider returned an unexpected response format.');
  }
  return value;
}

async function request(client, path, body) {
  const serialized = body && JSON.stringify(body);
  if (serialized && Buffer.byteLength(serialized) > 24000) throw new Error('Prompt is too large. Shorten it or start a new chat.');
  client.beforeSend?.();
  let response;
  try {
    response = await fetch(client.base + path, {
      method: body ? 'POST' : 'GET', headers: client.headers,
      body: serialized, redirect: 'error',
      signal: AbortSignal.timeout(body ? 90000 : 15000)
    });
    if (response.ok) return await providerJson(response, body ? 2 * 1024 * 1024 : 8 * 1024 * 1024);
  } catch (error) {
    if (error instanceof ProviderResponseError) throw error;
    if (error.name === 'TimeoutError') throw new Error('The provider timed out. Try a smaller request.');
    if (error instanceof SyntaxError) throw new Error('Expected JSON. Check your API base URL.');
    throw new Error('Cannot reach ' + providers[client.provider].name + '. Check the connection or start your local server.');
  }
  // Upstream errors can echo keys or request bodies. Never forward them.
  await response.body?.cancel();
  if (client.provider === 'openrouter' && body?.provider && [400, 404].includes(response.status)) {
    throw new Error('OpenRouter HTTP ' + response.status + '. Check the model ID and price limits. Structured Outputs support is required for generation.');
  }
  const hints = { 400: 'Check the model and its supported features.', 401: 'Check your API key.',
    403: 'Check your access to this API.', 404: 'Check the endpoint and model ID.',
    429: 'Check your quota or try again later.' };
  throw new Error('Provider HTTP ' + response.status + '. ' + (hints[response.status] || 'Try again later.'));
}

export async function listModels(body) {
  const client = connection(body, true);
  const result = await request(client, '/models');
  const ids = client.provider === 'gemini'
    ? result.models?.filter(m => m.supportedGenerationMethods?.includes('generateContent')).map(m => m.name.replace(/^models\//, ''))
    : result.data?.map(m => m.id);
  const models = [...new Set((ids || []).filter(validModel))].sort().slice(0, 5000);
  if (!models.length) throw new Error('No models found. Load a model or enter its ID manually.');
  return { models };
}

// The app schemas use a small subset of JSON Schema. Check non-strict providers
// before handing generated objects to the same renderers as OpenAI results.
function conforms(value, schema) {
  if (schema.type === 'object') return value && typeof value === 'object' && !Array.isArray(value)
    && schema.required.every(k => Object.hasOwn(value, k))
    && Object.keys(value).every(k => Object.hasOwn(schema.properties, k) && conforms(value[k], schema.properties[k]));
  if (schema.type === 'array') return Array.isArray(value) && value.every(item => conforms(item, schema.items));
  if (schema.type === 'string') return typeof value === 'string' && (!schema.enum || schema.enum.includes(value));
  return Number.isFinite(value) && (schema.type !== 'integer' || Number.isInteger(value))
    && value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity);
}

export async function complete(client, payload) {
  const { provider, model } = client;
  const { instructions, input, max_output_tokens: limit } = payload;
  const schema = payload.text?.format.schema;
  const system = instructions + (schema && provider !== 'openrouter' ? '\nReturn only a JSON object matching this JSON Schema:\n' + JSON.stringify(schema) : '');
  let text;
  if (provider === 'openai') {
    const result = await request(client, '/responses', payload);
    if (result.status && result.status !== 'completed') throw new Error('Incomplete response. Try a shorter prompt.');
    text = result.output?.flatMap(item => item.content || []).filter(part => part.type === 'output_text').map(part => part.text).join('\n');
  } else if (provider === 'anthropic') {
    const result = await request(client, '/messages', { model, system, messages: input, max_tokens: limit });
    text = result.content?.filter(part => part.type === 'text').map(part => part.text).join('\n');
  } else if (provider === 'gemini') {
    const result = await request(client, '/models/' + encodeURIComponent(model) + ':generateContent', {
      systemInstruction: { parts: [{ text: system }] },
      contents: input.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: limit, ...(schema && { responseMimeType: 'application/json' }) }
    });
    text = result.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text).join('');
  } else {
    const body = { model, messages: [{ role: 'system', content: system }, ...input], max_tokens: limit, stream: false };
    if (provider === 'openrouter') {
      body.provider = { max_price: routerRates[client.rate], allow_fallbacks: false };
    }
    if (provider === 'openrouter' && schema) {
      const { name, strict } = payload.text.format;
      body.response_format = { type: 'json_schema', json_schema: { name, strict, schema } };
      body.provider.require_parameters = true;
      body.plugins = [{ id: 'response-healing' }];
    }
    const result = await request(client, '/chat/completions', body);
    const choice = result.choices?.[0];
    if (schema && choice?.finish_reason === 'length') {
      throw new Error(payload.text.format.name === 'beat_buddy_arrangement'
        ? 'The beat hit the output limit. Try 2 bars or fewer tracks.'
        : 'The model hit its output limit. Try a shorter request.');
    }
    if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal) {
      throw new Error('The model declined this request. Try rephrasing it.');
    }
    text = choice?.message?.content;
  }
  if (typeof text !== 'string' || !text.trim()) throw new Error('No text returned. Check the selected model or try a shorter request.');
  if (!schema) return text.trim();
  let data;
  try {
    data = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
  } catch {
    throw new Error('The model returned an invalid project format (unreadable JSON). Try a shorter request.');
  }
  if (conforms(data, schema)) return data;
  throw new Error('The model returned an invalid project format (missing or invalid fields). Choose a model with Structured Outputs support.');
}

export async function testConnection(body) {
  const client = connection(body);
  await complete(client, { model: client.model, instructions: 'Reply briefly.', store: false,
    input: [{ role: 'user', content: 'Reply with OK.' }], max_output_tokens: requestPlan('test').tokens });
  return { connected: true };
}
