import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const child = spawn(resolve(process.argv[2], process.argv[3] || 'Start Beat Buddy.command'), ['--no-browser'], {stdio:['ignore','pipe','inherit']});
const lines = createInterface({ input:child.stdout });
try {
  const signal = AbortSignal.timeout(15000);
  const started = new Promise((ok,fail) => {
    lines.on('line', line => {
      const match = line.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) ok(match[0]);
    });
    child.on('exit', () => fail(new Error('Studio exited before startup')));
    signal.addEventListener('abort', () => fail(signal.reason));
  });
  const url = await started;
  const html = await (await fetch(url,{signal})).text();
  assert.ok(html.includes('THIS IS IN BETA AND VERY LIKELY BROKEN'));
  for (const asset of ['app.js','breaks.mjs','sleeve.css','tones.mjs','library.mjs','sampler.mjs','essentials.json']) assert.equal((await fetch(url+asset,{signal})).status,200);
  console.log('PASS Mac standalone launcher, beta warning and Studio assets');
} finally {
  lines.close();
  if (child.pid && child.exitCode === null) {
    const ended = once(child,'exit');
    child.kill('SIGINT');
    await ended;
  }
}
