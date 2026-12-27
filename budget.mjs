import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dailyLimits } from './public/providers.mjs';

export class BudgetError extends Error {}

// One small ledger for every Studio instance under this OS user. No keys,
// provider IDs, prompts, device identifiers or model replies are recorded.
export function makeBudget(directory = join(homedir(), '.beat-buddy'), now = Date.now) {
  const file = join(directory, 'usage.json');
  function read() {
    const day = new Date(now()).toISOString().slice(0, 10);
    let data;
    try { data = JSON.parse(readFileSync(file, 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { day, used: 0, limit: 10, last: 0 };
    }
    if (!dailyLimits.includes(data.limit) || !Number.isInteger(data.used) || data.used < 0 ||
        data.used > 50 || !Number.isSafeInteger(data.last) || typeof data.day !== 'string' || data.day > day)
      throw new BudgetError('Check your system clock and local AI usage file before sending requests.');
    return { day, used: data.day === day ? data.used : 0, limit: data.limit, last: data.last };
  }

  function access(change) {
    try {
      if (!change) return read();
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      // Serialize just the read-modify-write, never a network call. A stale
      // lock fails closed. Each UTC day uses a different lock name.
      const lock = join(directory, new Date(now()).toISOString().slice(0, 10) + '.lock');
      writeFileSync(lock, '', { flag: 'wx', mode: 0o600 });
      try {
        const data = read();
        change(data);
        const temporary = file + '.' + process.pid + '.tmp';
        writeFileSync(temporary, JSON.stringify(data), { mode: 0o600, flush: true });
        renameSync(temporary, file);
        return data;
      } finally { unlinkSync(lock); }
    } catch (error) {
      if (error instanceof BudgetError) throw error;
      throw new BudgetError(error.code === 'EEXIST' ? 'Another Studio is updating AI usage. Try again shortly.'
        : 'Cannot verify the daily AI limit. No provider request was sent. Offline tools still work.');
    }
  }

  return {
    status: () => access(),
    setLimit: limit => access(data => {
      if (!dailyLimits.includes(limit)) throw new BudgetError('Choose a listed daily limit.');
      data.limit = limit;
    }),
    reserve: () => access(data => {
      if (!data.limit) throw new BudgetError('Provider requests are paused in AI settings.');
      if (data.used >= data.limit) throw new BudgetError('Daily AI limit reached. Use offline tools or wait until 00:00 UTC.');
      if (now() - data.last < 2000) throw new BudgetError('Wait two seconds between provider requests.');
      data.last = now();
      data.used++;
    })
  };
}
