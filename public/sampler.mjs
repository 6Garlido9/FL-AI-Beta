import { RATE, encodePCM, cleanSound } from './tones.mjs';
import { checkWav } from './kits.mjs';

export function noteNumber(value) {
  const match=/^([A-G])([#b]?)(-?\d)$/i.exec(String(value));
  const n=match?12*(Number(match[3])+1)+'C D EF G A B'.indexOf(match[1].toUpperCase())+
    (match[2]==='#'?1:match[2]==='b'?-1:0):Number(value);
  if(!Number.isInteger(n)||n<0||n>127)throw Error('Use a note like C4 or a MIDI number from 0 to 127.');
  return n;
}
export function parseSFZ(text) {
  if(text.length>512000 || /#include|#define/.test(text))throw Error('Use a self-contained SFZ with WAV regions.');
  const result=[];
  let global={},group={},prefix='';
  for(const [,type,body] of text.replace(/\/\/[^\n]*/g,'').matchAll(/<(\w+)>([^<]*)/g)){
    const fields=Object.fromEntries([...body.matchAll(/(\w+)\s*=\s*(.*?)(?=\s+\w+\s*=|$)/gs)].map(m=>[m[1],m[2].trim().replace(/^"|"$/g,'')]));
    if(type==='control')prefix=fields.default_path||'';
    if(type==='global'){global=fields;group={};}
    if(type==='group')group=fields;
    if(type!=='region')continue;
    const f={...global,...group,...fields};
    if(!f.sample||f.trigger==='release')continue;
    result.push({file:(prefix+f.sample).replaceAll('\\','/'),root:noteNumber(f.pitch_keycenter??f.key??60),
      lo:noteNumber(f.lokey??f.key??0),hi:noteNumber(f.hikey??f.key??127),
      start:f.loop_mode==='no_loop'?0:Number(f.loop_start||0),end:Number(f.loop_end||0),
      low:Number(f.lovel??0),high:Number(f.hivel??127)});
  }
  return layer(result);
}
function layer(regions) {
  const preferred=regions.filter(r=>r.low<=88&&r.high>=88);
  const list=preferred.length?preferred:regions;
  const seen=new Set(),out=[];
  for(const row of list){
    const key=row.lo+':'+row.hi;
    if(seen.has(key))continue;
    seen.add(key);out.push(row);
  }
  if(!out.length||out.length>32)throw Error('Choose an instrument with 1 to 32 key regions in a single velocity layer.');
  return out;
}

// Read only uncompressed SF2 sample data, instrument bags and generators.
// All RIFF ranges stay inside their enclosing chunk. No external file access.
export function readSF2(bytes){
  const v=new DataView(bytes);
  const word=i=>v.getUint16(i,true),dword=i=>v.getUint32(i,true);
  const tag=(i,n=4)=>String.fromCharCode(...new Uint8Array(bytes,i,n)).split('\0')[0].trim();
  const fail=()=>{throw Error('Choose a complete, uncompressed SF2 instrument bank.');};
  if(bytes.byteLength<12||tag(0)!=='RIFF'||tag(8)!=='sfbk'||dword(4)+8>bytes.byteLength)fail();
  const tables=new Map();
  let total=0;
  function scan(i,end,level){
    while(i+8<=end){
      const size=dword(i+4),key=tag(i),start=i+8;
      if(start+size>end||++total>8192)fail();
      if(key==='LIST'&&!level&&size>=4)scan(start+4,start+size,1);
      else if(level)tables.set(key,{start,size});
      i=start+size+(size&1);
    }
  }
  scan(12,dword(4)+8,0);
  function table(name,stride){
    const t=tables.get(name);
    if(!t||t.size%stride)fail();
    const length=t.size/stride;
    return {length,at(index){if(index<0||index>=length)fail();return t.start+index*stride;}};
  }
  const inst=table('inst',22),bag=table('ibag',4),gen=table('igen',4),sh=table('shdr',46),pcm=table('smpl',2);
  if(inst.length<2||inst.length>4097)fail();
  return {
    names:Array.from({length:inst.length-1},(_,i)=>tag(inst.at(i),20)||'Instrument '+(i+1)),
    regions(index){
      const start=word(inst.at(index)+20),end=word(inst.at(index+1)+20);
      if(end>bag.length-1||end-start>2048)fail();
      let common={lo:0,hi:127,low:0,high:127};
      const regions=[];
      for(let j=start;j<end;j++){
        const r={...common};
        const first=word(bag.at(j)),last=word(bag.at(j+1));
        if(last>gen.length||last-first>256)fail();
        for(let i=first;i<last;i++){
          const g=gen.at(i),op=word(g),amount=word(g+2);
          if(op===43){r.lo=amount&255;r.hi=amount>>8;}
          if(op===44){r.low=amount&255;r.high=amount>>8;}
          if(op===53)r.sample=amount;
          if(op===54)r.repeat=amount&1;
          if(op===58&&amount<=127)r.root=amount;
        }
        if(r.sample===undefined){common=r;continue;}
        if(r.sample>=sh.length-1)fail();
        const p=sh.at(r.sample),a=dword(p+20),b=dword(p+24),rate=dword(p+36);
        if(b<=a||b>pcm.length||rate<8000||rate>192000||(word(p+44)&0x8000))fail();
        regions.push({...r,rate,root:r.root??v.getUint8(p+40),start:r.repeat?dword(p+28)-a:0,
          end:r.repeat?dword(p+32)-a:0,read:i=>v.getInt16(pcm.at(a+i),true)/32768,length:b-a});
      }
      return layer(regions);
    }
  };
}
function compact(r,count){
  const ratio=r.rate/RATE;
  const limit=Math.min(Math.floor(435000/count),RATE*6);
  const looped=r.start>0&&r.end>r.start+16&&r.end<=r.length&&r.end/ratio<=limit;
  const frames=Math.min(limit,Math.floor((looped?r.end:r.length)/ratio));
  if(frames<16)throw Error('A sample region is too short.');
  const data=new Float32Array(frames);
  for(let i=0;i<frames;i++){
    const p=i*ratio,j=Math.floor(p),a=r.read(j);
    data[i]=(a+(r.read(Math.min(j+1,r.length-1))-a)*(p-j))*(looped?1:Math.min(1,(frames-i)/220));
  }
  return {lo:r.lo,hi:r.hi,root:r.root,loop:looped?Math.round(r.start/ratio):0,pcm:encodePCM(data)};
}
export async function importSounds(files,context,root,choose) {
  if(!files.length||files.length>1024)throw Error('Choose a WAV, SF2, or SFZ with its WAVs.');
  const main=files.find(f=>/\.(sfz|sf2|json)$/i.test(f.name))||files[0];
  const name=main.name.replace(/\.\w+$/,'');
  if(main.size>128*1024*1024)throw Error('Choose a bank under 128 MiB.');
  let zones,title=name;
  if(/\.json$/i.test(main.name)){
    if(main.size>6000000)throw Error('Sound packs must be under 6 MB.');
    return unpack(JSON.parse(await main.text()));
  }
  if(/\.sf2$/i.test(main.name)){
    const bank=readSF2(await main.arrayBuffer());
    const index=await choose(bank.names);
    if(index===null)return [];
    title=bank.names[index];
    const regions=bank.regions(index);
    zones=regions.map(r=>compact(r,regions.length));
  } else {
    if(/\.sfz$/i.test(main.name)&&main.size>512000)throw Error('Choose a smaller SFZ.');
    const regions=/\.sfz$/i.test(main.name)?parseSFZ(await main.text()):[{lo:0,hi:127,root:noteNumber(root),file:main.name}];
    zones=[];
    for(const r of regions){
      const matches=files.filter(f=>f.name.toLowerCase()===r.file.split('/').pop().toLowerCase());
      if(matches.length!==1)throw Error('Select the SFZ and its WAVs together. Missing or duplicate file: '+r.file);
      const file=matches[0];
      if(file.size>24*1024*1024)throw Error('Each WAV must be under 24 MiB.');
      const bytes=await file.arrayBuffer();
      checkWav(bytes,60,context().sampleRate);
      const header=new DataView(bytes);
      let fmt=12;
      while(header.getUint32(fmt)!==0x666d7420){
        const size=header.getUint32(fmt+4,true);fmt+=8+size+(size&1);
      }
      const rate=header.getUint32(fmt+12,true);
      const audio=await context().decodeAudioData(bytes);
      const channels=Array.from({length:audio.numberOfChannels},(_,c)=>audio.getChannelData(c));
      const scale=audio.sampleRate/rate;
      zones.push(compact({...r,start:r.start*scale,end:r.end*scale,rate:audio.sampleRate,length:audio.length,
        read:i=>channels.reduce((sum,c)=>sum+c[i],0)/channels.length},regions.length));
    }
  }
  return [cleanSound({id:'sample',name:title,zones},'melody')];
}
export function unpack(pack){
  if(pack?.format!=='BeatBuddyPack1'||!Array.isArray(pack.sounds)||!pack.sounds.length||pack.sounds.length>32)
    throw Error('Choose a Beat Buddy sound pack.');
  return pack.sounds.map(s=>{
    const clean=cleanSound(s,s.drums?'drums':'melody');
    if(!clean)throw Error('Unknown instrument in pack.');
    return {...clean,name:String(s.name||s.id).slice(0,56),drums:!!s.drums};
  });
}
