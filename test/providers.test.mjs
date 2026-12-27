import test from 'node:test';
import assert from 'node:assert/strict';
import { complete, connection, listModels, testConnection } from '../ai-client.mjs';
import { providers } from '../public/providers.mjs';

const key = 'example-key';
const settings = { apiKey: key, model: 'studio' };
const input = [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' }, { role: 'user', content: 'more' }];
const payload = { model: 'studio', input, instructions: 'Be concise.', max_output_tokens: 512, store: false };

test('all provider presets route chat and authentication to the intended endpoint', async t => {
  let reply, url, options;
  t.mock.method(globalThis, 'fetch', async (target, init) => {
    url = target;
    options = init;
    return Response.json(reply);
  });
  for (const [provider, config] of Object.entries(providers)) {
    const client = connection({ ...settings, provider, baseUrl: 'https://example.org/v1' });
    const native = {
      openai: ['/responses', { output: [{ content: [{ type: 'output_text', text: 'OK' }] }] }],
      anthropic: ['/messages', { content: [{ type: 'text', text: 'OK' }] }],
      gemini: ['/models/studio:generateContent', { candidates: [{ content: { parts: [{ text: 'OK' }] } }] }]
    };
    const [path, data] = native[provider] || ['/chat/completions', { choices: [{ message: { content: 'OK' } }] }];
    reply = data;
    assert.equal(await complete(client, payload), 'OK');
    assert.equal(url, (config.base || 'https://example.org/v1') + path);
    assert.equal(options.redirect, 'error');
    assert.ok(!options.body.includes(key));
    const sent = JSON.parse(options.body);
    if (provider === 'gemini') {
      assert.equal(options.headers['x-goog-api-key'], key);
      assert.equal(sent.contents[1].role, 'model');
    } else if (provider === 'anthropic') {
      assert.equal(options.headers['x-api-key'], key);
      assert.deepEqual(sent.messages, input);
    } else {
      assert.equal(options.headers.Authorization, 'Bearer ' + key);
      if (provider === 'openai') assert.deepEqual(sent, payload);
      else assert.deepEqual(sent.messages.slice(1), input);
    }
  }
});

test('keyless local servers, namespaced model IDs and custom URL validation', () => {
  for (const provider of ['ollama', 'lmstudio']) {
    assert.equal(connection({ provider, model: 'lab/model:8b' }).headers.Authorization, undefined);
  }
  for (const baseUrl of ['http://example.org', 'https://user:pass@example.org', 'file:///test', 'https://example.org?token=x']) {
    assert.throws(() => connection({ ...settings, provider: 'custom', baseUrl }), /HTTPS/);
  }
  assert.throws(() => connection({ ...settings, provider: 'constructor' }), /Unknown/);
  assert.throws(() => connection({ ...settings, model: '../models' }), /model/);
});

test('Gemini model discovery excludes non-generative models', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: 'models/chat', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/embed', supportedGenerationMethods: ['embedContent'] }
  ] }));
  assert.deepEqual(await listModels({ provider: 'gemini', apiKey: key }), { models: ['chat'] });
});

test('structured replies accept JSON fences and reject missing or invalid fields', async t => {
  let content = '```json\n{"tempo":120}\n```';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message: { content } }] }));
  const schema = { type: 'object', properties: { tempo: { type: 'integer', minimum: 40 } }, required: ['tempo'] };
  const run = () => complete(connection({ provider: 'ollama', model: 'studio' }),
    { ...payload, text: { format: { schema } } });
  assert.deepEqual(await run(), { tempo: 120 });
  for (content of ['{}', '{"tempo":20}', 'not JSON']) await assert.rejects(run, /invalid project format/);
});

test('upstream errors never echo credentials', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { message: key } }, { status: 401 }));
  await assert.rejects(testConnection(settings), error => error.message.includes('401') && !error.message.includes(key));
});

test('OpenRouter auto requests strict outputs only for structured work and never retries invalid replies', async t => {
  const client = connection({ provider: 'openrouter', model: 'openrouter/auto', apiKey: key });
  const schema = { type: 'object', properties: { pitch: { type: 'integer', maximum: 127 } },
    required: ['pitch'], additionalProperties: false };
  const format = { type: 'json_schema', name: 'beat_buddy_arrangement', strict: true, schema };
  const run = () => complete(client, { ...payload, text: { format } });
  const requests = [];
  let content = '{"pitch":36}', reason = 'stop', status = 200;
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    requests.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: reason, message: { content } }] }, { status });
  });
  assert.deepEqual(await run(), { pitch: 36 });
  const sent = requests[0];
  assert.equal(sent.model, 'openrouter/auto');
  assert.deepEqual(sent.response_format, { type: 'json_schema', json_schema: { name: format.name, strict: true, schema } });
  assert.deepEqual(sent.provider, { require_parameters: true, allow_fallbacks: false, max_price: { prompt: 1, completion: 4, request: 0 } });
  assert.deepEqual(sent.plugins, [{ id: 'response-healing' }]);
  assert.equal(sent.stream, false);
  content = 'OK';
  assert.equal(await complete(client, payload), 'OK');
  for (const field of ['response_format', 'plugins']) assert.ok(!(field in requests[1]));
  assert.deepEqual(requests[1].provider.max_price, sent.provider.max_price);
  content = '{"pitch":128}';
  await assert.rejects(run, /invalid fields/);
  content = key;
  await assert.rejects(run, e => /unreadable JSON/.test(e.message) && !e.message.includes(key));
  reason = 'length';
  content = '';
  await assert.rejects(run, /output limit.*2 bars/);
  status = 404;
  await assert.rejects(run, /404.*Structured Outputs/);
  assert.equal(requests.length, 6);
});

test('provider reply limits cover both advertised and streamed bytes without quoting content', async t => {
  let reply = new Response('{}', { headers: { 'content-length': '3000000' } });
  t.mock.method(globalThis, 'fetch', async () => reply);
  const check = () => testConnection(settings);
  await assert.rejects(check, /too large/);
  reply = new Response(JSON.stringify({ value: key + ' '.repeat(2 * 1024 * 1024) }));
  await assert.rejects(check, error => /too large/.test(error.message) && !error.message.includes(key));
  reply = Response.json(null);
  await assert.rejects(check, /unexpected response format/);
});

test('connection tests stay short and OpenRouter zero pricing applies even to chat', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({ choices: [{ message: { content: 'OK' } }] });
  });
  await testConnection({ ...settings, provider: 'openrouter', routerRate: 'free' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].max_tokens,32);
  assert.deepEqual(calls[0].provider.max_price,{prompt:0, completion:0, request:0});
  assert.equal(calls[0].provider.allow_fallbacks,false);
});

test('connection failures are counted once and oversized input is stopped before reservation', async t => {
  let sends=0, reservations=0;
  t.mock.method(globalThis,'fetch',async () => { sends++; throw new Error('test'); });
  const client=connection({ ...settings, beforeSend: () => reservations++ });
  await assert.rejects(complete(client,{...payload,instructions:'x'.repeat(25000)}),/too large/);
  assert.equal(reservations,0);
  await assert.rejects(complete(client,payload),/Cannot reach/);
  assert.equal(sends,1);
  assert.equal(reservations,1);
});
