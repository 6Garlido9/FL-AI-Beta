import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

let server, origin, session;
const testHome = mkdtempSync(join(tmpdir(), 'beat-usage-'));

before(async () => {
  server = spawn(process.execPath, ['server.mjs', '--no-browser'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, HOME: testHome, USERPROFILE: testHome, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true
  });
  const lines = createInterface({ input: server.stdout });
  try {
    const [line] = await Promise.race([
      once(lines, 'line', { signal: AbortSignal.timeout(10000) }),
      once(server, 'exit').then(([code]) => { throw new Error('Server exited with ' + code); })
    ]);
    origin = new URL(line.match(/http:\/\/127\.0\.0\.1:\d+/)[0]).origin;
    const page = await (await fetch(origin)).text();
    session = page.match(/name="studio-session" content="([a-f0-9]{64})"/)?.[1];
    assert.ok(session);
  } finally {
    lines.close();
  }
});

after(async () => {
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
});

function post(route, body, headers = {}) {
  return fetch(origin + '/api/' + route, {
    method: 'POST', body, headers: { origin, 'x-beat-buddy-session': session, 'content-type': 'application/json', ...headers }
  });
}

test('the plug-in URL and browser assets load with the expected content types', async () => {
  for (const [path, type] of [
    ['/?bpm=145', 'text/html'], ['/styles.css', 'text/css'],
    ['/app.js', 'text/javascript'], ['/music-core.mjs', 'text/javascript'], ['/audio-engine.mjs', 'text/javascript'],
    ['/breaks.mjs', 'text/javascript'], ['/sleeve.css', 'text/css'], ['/kits.mjs', 'text/javascript'], ['/pack-ui.mjs', 'text/javascript'],
    ['/workshops.mjs', 'text/javascript'], ['/providers.mjs', 'text/javascript'], ['/editor.mjs', 'text/javascript'],
    ['/essentials.json','application/json'],['/library.mjs','text/javascript'],['/sampler.mjs','text/javascript'],['/tones.mjs','text/javascript'],
    ['/song.mjs', 'text/javascript'], ['/wav.mjs', 'text/javascript'], ['/host.mjs', 'text/javascript']
  ]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type').split(';')[0], type);
    assert.ok((await response.text()).length > 0);
  }
});

test('server keeps project files private and rejects unsupported methods', async () => {
  assert.equal((await fetch(origin + '/server.mjs')).status, 404);
  assert.equal((await fetch(origin, { method: 'PUT' })).status, 405);
});

test('AI routes reject requests without a key', async () => {
  const requests = {
    generate: { prompt: 'Soft drums' }, coach: { prompt: 'Slow groove' },
    ideas: { prompt: 'Rain' }, learn: { topic: 'Tempo' }, lyrics: { theme: 'Winter' },
    plugin: { brief: 'Soft bass' }, chat: { messages: [{ role: 'user', content: 'Hello' }] }
  };
  for (const [route, payload] of Object.entries(requests)) {
    const response = await post(route, JSON.stringify(payload));
    assert.equal(response.status, 400, route);
    assert.match((await response.json()).error, /API key/, route);
  }
});

test('API checks origin, content type, JSON syntax and request size', async () => {
  assert.equal((await post('chat', '{}', { origin: 'https://example.org' })).status, 403);
  assert.equal((await post('chat', '{}', { 'content-type': 'text/plain' })).status, 415);
  const malformed = await post('chat', '{');
  assert.equal(malformed.status, 400);
  assert.match((await malformed.json()).error, /JSON/);
  assert.equal((await post('chat', 'x'.repeat(128 * 1024 + 1))).status, 413);
});

test('a keyless custom server supports model discovery, testing and all seven tools', async t => {
  function sample(schema) {
    if (schema.type === 'array') return [sample(schema.items)];
    if (schema.type === 'object') return Object.fromEntries(
      Object.entries(schema.properties).map(([field, sub]) => [field, sample(sub)]));
    if (schema.type === 'string') return schema.enum?.[0] ?? 'Test';
    return schema.minimum ?? 1;
  }
  let received, calls = 0;
  const status = async (input = {}) => (await post('budget', JSON.stringify(input))).json();
  assert.equal((await status()).used, 0);
  const fake = createServer(async (req, res) => {
    calls++;
    res.setHeader('content-type', 'application/json');
    if (req.headers.authorization) return res.writeHead(401).end('{}');
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'local:8b' }] }));
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end('{}');
    let body = '';
    for await (const chunk of req) body += chunk;
    const { messages, model } = JSON.parse(body);
    received = messages;
    if (model !== 'local:8b') return res.writeHead(400).end('{}');
    const schema = messages[0].content.split('JSON Schema:\n')[1];
    const content = schema ? JSON.stringify(sample(JSON.parse(schema))) : 'OK';
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  fake.listen(0, '127.0.0.1');
  await once(fake, 'listening');
  t.after(() => fake.close());
  const config = { provider: 'custom', model: 'local:8b', baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1/' };
  const sketch = { bpm: 120, bars: 4, trackTypes: ['melody'], prompt: 'Keys' };
  const cases = {
    models: [{}, 'models'], test: [{}, 'connected'], generate: [sketch, 'arrangement'],
    coach: [sketch, 'recommendation'], ideas: [{ prompt: 'Rain' }, 'ideas'],
    learn: [{ topic: 'Tempo' }, 'lesson'], lyrics: [{ theme: 'Winter' }, 'lyrics'],
    plugin: [{ brief: 'Bass' }, 'blueprint'], chat: [{ messages: [{ role: 'user', content: 'Help' }] }, 'reply']
  };
  assert.equal((await status({limit:0})).limit,0);
  assert.equal((await post('test',JSON.stringify(config))).status,429);
  assert.equal(calls,0);
  await status({limit:10});
  for (const [route, [body, field]] of Object.entries(cases)) {
    if (calls) await wait(2020);
    const response = await post(route, JSON.stringify({ ...config, ...body }));
    const data = await response.json();
    assert.equal(response.status, 200, route + ' ' + data.error);
    assert.ok(data[field], route);
    if (route === 'models') {
      assert.equal((await post('test', JSON.stringify(config))).status,429);
      assert.equal(calls,1);
    }
  }
  const messages = [{ role: 'user', content: 'Start' }, { role: 'assistant', content: 'x'.repeat(2200) }, { role: 'user', content: 'Continue' }];
  await wait(2020);
  const followup = await post('chat', JSON.stringify({ ...config, messages }));
  assert.equal(followup.status, 200);
  assert.deepEqual(received.slice(1), messages);
  assert.equal((await status()).used,10);
  assert.equal((await post('test',JSON.stringify(config))).status,429);
  assert.equal(calls,10);
  await status({limit:20});
  await wait(2020);
  const instrumental = await post('ideas', JSON.stringify({ ...config, prompt: 'Rain', vocal: 'Instrumental' }));
  assert.equal((await instrumental.json()).ideas[0].lyricSeed, '');
  assert.equal((await status()).used,11);
  assert.equal(calls,11);
});

test('only same-origin Studio sessions submit JSON objects and HTML stays private', async () => {
  const page = await fetch(origin);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match(page.headers.get('permissions-policy'), /microphone=\(\)/);
  assert.equal((await post('chat','{}',{'x-beat-buddy-session':''})).status,403);
  assert.equal((await post('chat','{}',{'x-beat-buddy-session':'previous-session'})).status,403);
  assert.equal((await post('chat','[]')).status,400);
  assert.equal((await post('chat','null')).status,400);
  assert.equal((await post('chat','{}',{'content-type':'application/json; charset=utf-8'})).status,400);
});

test('only approved pack names are accepted and local lookups leave the credit budget alone',async()=>{
  const usage=async()=> (await (await post('budget','{}')).json()).used;
  const before=await usage();
  assert.equal((await post('sounds',JSON.stringify({name:'invalid',download:true}))).status,400);
  const result=await post('sounds',JSON.stringify({name:'Organic'}));
  assert.deepEqual(await result.json(),{installed:false});
  assert.equal(await usage(),before);
});
