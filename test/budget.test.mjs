import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makeBudget } from '../budget.mjs';
import { requestPlan } from '../public/providers.mjs';

test('daily usage survives Studio restarts, shares across instances and resets at midnight UTC', () => {
  const folder = mkdtempSync(join(tmpdir(), 'bb-budget-'));
  let time = Date.UTC(2026, 1, 15, 23, 58);
  const open = () => makeBudget(folder, () => time);
  const a = open(), b = open();
  assert.equal(a.status().limit, 10);
  a.setLimit(5);
  for (let i=0; i<5; i++) {
    a.reserve();
    assert.throws(() => b.reserve(), /two seconds|limit reached/);
    time += 2100;
  }
  assert.equal(open().status().used,5);
  assert.throws(() => b.reserve(),/limit reached/);
  b.setLimit(0);
  assert.throws(() => a.reserve(),/paused/);
  time += 120000;
  assert.equal(b.status().used,0);
  assert.equal(b.status().limit,0);
  assert.throws(() => a.setLimit(10000),/listed/);
  const path = join(folder,'usage.json');
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(path,'utf8'))).sort(), ['day','last','limit','used']);
  writeFileSync(path,'incomplete');
  assert.throws(() => open().reserve(),/Cannot verify/);
});

test('all provider actions have a plan and small requests have smaller output caps', () => {
  for (const tool of ['generate','chat','learn','ideas','lyrics','plugin','coach','test','models']) {
    assert.ok(requestPlan(tool).tokens <= 5000);
  }
  assert.ok(requestPlan('generate',{bars:1,trackTypes:['bass']}).tokens < requestPlan('generate',{bars:8}).tokens);
  assert.ok(requestPlan('lyrics',{structure:'Hook ideas only'}).tokens < requestPlan('lyrics').tokens);
  assert.equal(requestPlan('models').tokens,0);
});
