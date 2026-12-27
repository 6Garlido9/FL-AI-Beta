import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

let server, origin;

before(async () => {
  server = spawn(process.execPath, ['server.mjs', '--no-browser'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: '0' },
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
    method: 'POST', body, headers: { origin, 'content-type': 'application/json', ...headers }
  });
}

test('the plug-in URL and browser assets load with the expected content types', async () => {
  for (const [path, type] of [
    ['/?bpm=145', 'text/html'], ['/styles.css', 'text/css'],
    ['/app.js', 'text/javascript'], ['/music-core.mjs', 'text/javascript']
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
