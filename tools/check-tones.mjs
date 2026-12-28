import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { hostSnapshot } from '../public/host.mjs';
import { unpack } from '../public/sampler.mjs';
import { preset } from '../public/tones.mjs';

const [checker,binary]=process.argv.slice(2);
const [keys,strings,drums]=unpack(JSON.parse(readFileSync(new URL('../public/essentials.json',import.meta.url))));
const tracks=['melody','chords','bass','drums','pad'].map((role,i)=>({
  role,name:role,sound:[keys,strings,preset('reese'),drums,preset('mist')][i],
  notes:[{pitch:role==='drums'?36:60,startBeat:0,durationBeats:1,velocity:98}]
}));
const input=hostSnapshot({bars:4,bpm:120,tracks},null,true).slice(6);
execFileSync(checker,[binary,'--bank'],{input,stdio:['pipe','inherit','inherit']});
