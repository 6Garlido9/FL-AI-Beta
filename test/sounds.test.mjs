import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanSound, instruments, preset, suggested, encodePCM, decodePCM } from '../public/tones.mjs';
import { readSF2, parseSFZ, unpack, importSounds, noteNumber } from '../public/sampler.mjs';
import { renderPreview } from '../public/audio-engine.mjs';
import { hostSnapshot } from '../public/host.mjs';
import { sanitiseProject } from '../public/music-core.mjs';
import { encodeWav } from '../public/wav.mjs';

const essentials=unpack(JSON.parse(readFileSync(new URL('../public/essentials.json',import.meta.url))));
const projectFor=sound=>({bpm:120,bars:1,tracks:[{name:'Sound',
  role:sound.drums||instruments[sound.id]?.group==='Drums'?'drums':'melody',sound,
  notes:[{pitch:sound.drums?36:60,velocity:96,startBeat:0,durationBeats:2}]}]});
test('all factory voices and recorded instruments render finite, audible audio',()=>{
  const seen=new Set();
  for(const s of [...Object.keys(instruments).map(preset),...essentials]){
    const p=projectFor(s);
    if(p.tracks[0].role==='drums')p.tracks[0].notes[0].pitch=36;
    const mix=renderPreview(p,24000);
    assert.ok(mix.every(Number.isFinite));
    assert.ok(mix.some(n=>Math.abs(n)>.01),s.name||s.id);
    seen.add(mix.slice(400,430).join());
  }
  assert.equal(essentials.length,3);
  assert.ok(seen.size>=30);
  assert.equal(suggested('bass','jungle'),'reese');
  assert.equal(suggested('bass','trap'),'eight');
});

test('sample and knob settings survive host recall without arbitrary fields',()=>{
  const project=projectFor({...essentials[0],drive:900,secret:'never-save-me'});
  const snapshot=hostSnapshot(project,null,true);
  assert.ok(!snapshot.includes('never-save-me'));
  assert.ok(snapshot.includes(' banks 1 '));
  const saved=sanitiseProject(JSON.parse(snapshot.split('\n')[1]));
  const sound=saved.tracks[0].sound;
  assert.equal(sound.drive,100);
  assert.deepEqual(sound.zones,essentials[0].zones);
  assert.equal(cleanSound({id:'reese'},'drums'),undefined);
  assert.throws(()=>cleanSound({id:'sample',zones:[{lo:0,hi:127,root:60,pcm:'xxx'}]},'melody'));
  assert.ok(snapshot.length<8*1024*1024);
});

test('single notes, SFZ key names and explicit WAV regions',async()=>{
  assert.equal(noteNumber('C4'),60);
  assert.equal(noteNumber('Bb3'),58);
  const sfz='<group> lovel=1 hivel=127\n<region> lokey=C2 hikey=G7 pitch_keycenter=C4 sample=Keys/A note.wav';
  assert.equal(parseSFZ(sfz)[0].file,'Keys/A note.wav');
  assert.throws(()=>parseSFZ('#include "untrusted.sfz"'));
  const pcm=Float32Array.from({length:2205},(_,i)=>.3*Math.sin(i/9));
  assert.ok(Math.abs(decodePCM(encodePCM(pcm))[6]-pcm[6])<.0001);
  const file=new File([encodeWav(pcm,pcm,22050)],'A note.wav');
  const context=()=>({sampleRate:22050,decodeAudioData:async()=>({sampleRate:22050,length:pcm.length,numberOfChannels:1,getChannelData:()=>pcm})});
  const [solo]=await importSounds([file],context,'F3');
  assert.equal(solo.zones[0].root,53);
  const [bank]=await importSounds([new File([sfz],'test.sfz'),file],context);
  assert.equal(bank.zones[0].lo,36);
  assert.equal(bank.zones[0].hi,103);
  await assert.rejects(importSounds([new File([sfz],'bad.sfz')],context),/Missing/);
});

function fixture(){
  const chunk=(tag,...data)=>{
    const payload=Buffer.concat(data);
    const h=Buffer.alloc(8);h.write(tag);h.writeUInt32LE(payload.length,4);
    return Buffer.concat([h,payload]);
  };
  const inst=Buffer.alloc(44),bag=Buffer.alloc(8),gen=Buffer.alloc(8),sh=Buffer.alloc(92);
  inst.write('Fixture');inst.writeUInt16LE(1,42);
  bag.writeUInt16LE(1,4);gen.writeUInt16LE(53);
  sh.writeUInt32LE(256,24);sh.writeUInt32LE(22050,36);sh[40]=64;sh[44]=1;
  const pcm=Buffer.alloc(512);pcm.writeInt16LE(16384,10);
  const file=chunk('RIFF',Buffer.from('sfbk'),chunk('LIST',Buffer.from('sdta'),chunk('smpl',pcm)),
    chunk('LIST',Buffer.from('pdta'),chunk('inst',inst),chunk('ibag',bag),chunk('igen',gen),chunk('shdr',sh)));
  return Uint8Array.from(file).buffer;
}

test('PCM SoundFont selection, mapping, data and truncation checks',async()=>{
  const bytes=fixture(),bank=readSF2(bytes);
  assert.deepEqual(bank.names,['Fixture']);
  assert.equal(bank.regions(0)[0].read(5),.5);
  const [sound]=await importSounds([new File([bytes],'bank.sf2')],null,null,()=>0);
  assert.equal(sound.zones[0].root,64);
  assert.throws(()=>readSF2(bytes.slice(0,-2)));
  assert.throws(()=>bank.regions(20));
});

test('stereo width and envelopes affect rendered sound',()=>{
  const p=projectFor(preset('mist'));
  const r=new Float32Array(48000);
  const l=renderPreview(p,24000,{},undefined,r);
  assert.ok(l.some((x,i)=>Math.abs(x-r[i])>.001));
  assert.ok(l.some((x,i)=>i>26000&&Math.abs(x)>.01));
});
