// Run after preparing the CC0 banks. Never overwrite an earlier release.
import { readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { preset } from '../public/tones.mjs';
import { unpack } from '../public/sampler.mjs';

const [organic,folder]=process.argv.slice(2);
const packs={
  Breakbeat:[
    ['jungle','Warehouse breaks',{drive:26,tone:88,width:40}],
    ['dnb','Dry roller',{tone:74,warm:35,space:0}],
    ['reese','Tunnel bass',{detune:58,drive:40,tone:35}],
    ['hammer','Dub stab',{delay:52,release:6,space:40}],
    ['mist','Rain wash',{attack:58,detune:43,space:68}]],
  Underground:[
    ['eight','Concrete 808',{drive:75,glide:45,tone:59}],
    ['sub','Basement',{drive:21,release:34,warm:36}],
    ['trap','Deep trap',{drive:29,tone:71,space:0}],
    ['bell','Midnight bell',{delay:36,detune:10,tone:51}],
    ['grit','Overpass',{warm:26,tone:40,glide:9}]],
  'After-Hours':[
    ['house','Garage kit',{space:18,drive:14,tone:85}],
    ['techno','Factory',{drive:49,warm:32,width:39}],
    ['acid','Laser bass',{delay:31,drive:58,glide:23}],
    ['saw','Sunrise',{attack:8,release:36,space:46,detune:49}],
    ['organ','Organ stab',{delay:19,drive:28,release:11}]],
  Dreamscape:[
    ['grain','Stardust',{space:79,delay:49,attack:27,width:92}],
    ['sun','Cloud cover',{warm:30,detune:40,attack:50,width:75}],
    ['pluck','Ripple',{tone:46,delay:75,space:48}],
    ['score','Dusk',{attack:75,space:69,release:94,detune:24}],
    ['tines','Dream keys',{tone:54,space:68,release:46,delay:28}]],
  Organic:null
};
const hashes={};
for(const [name,rows] of Object.entries(packs)){
  const pack=rows?{format:'BeatBuddyPack1',sounds:rows.map(([id,label,settings])=>({...preset(id),name:label,drums:['house','techno','jungle','dnb','trap'].includes(id),...settings}))}:JSON.parse(readFileSync(organic));
  unpack(pack);
  const bytes=JSON.stringify(pack);
  const file='Beat-Buddy-v1.5.0-'+name+'.bbpack.json';
  writeFileSync(join(folder,file),bytes,{flag:'wx'});
  hashes[name]=createHash('sha256').update(bytes).digest('hex');
}
console.log(JSON.stringify(hashes));
