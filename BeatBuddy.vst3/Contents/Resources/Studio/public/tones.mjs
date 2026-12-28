// The browser builds the same small PCM bank that travels with the VST3 score.
// Rates are fixed so an octave and a sample loop mean the same thing on any device.
export const RATE = 22050;
export const knobs = {attack:'Attack',release:'Release',tone:'Brightness',warm:'Warmth',detune:'Detune',drive:'Drive',glide:'Glide',space:'Room',delay:'Delay',width:'Width'};
export const defaults = {attack:1,release:16,tone:76,warm:8,detune:0,drive:0,glide:0,space:8,delay:0,width:24};
const catalogue = [
  ['Keys','tines','Velvet tines',1.45,{warm:27,release:32}],
  ['Keys','dust','Dusty electric',2,{warm:41,tone:44,detune:12}],
  ['Keys','organ','Drawbar organ',0,{attack:3,release:7,drive:16}],
  ['Keys','hammer','Studio hammer',1.7,{release:23,space:16}],
  ['Bass','sub','Deep sub',0.15,{release:4,space:0,width:0}],
  ['Bass','eight','Sliding 808',.75,{release:23,drive:28,glide:20,space:0,width:0}],
  ['Bass','reese','Reese',.08,{detune:37,tone:43,drive:30,space:0,width:12}],
  ['Bass','acid','Acid line',1.1,{tone:86,drive:48,glide:16,space:0}],
  ['Bass','finger','Finger bass',2.2,{tone:54,release:8,space:0}],
  ['Synth','saw','Wide saw',.32,{detune:34,width:63,release:29}],
  ['Synth','lead','Pulse lead',.22,{glide:10,delay:17}],
  ['Synth','pluck','Glass pluck',4,{delay:28,space:23,release:36}],
  ['Synth','bell','FM bell',2.4,{space:31,release:64}],
  ['Pads','mist','Night mist',.09,{attack:43,release:82,tone:48,detune:32,width:80,space:47}],
  ['Pads','sun','Warm analog',.13,{attack:28,release:60,tone:40,detune:18,warm:31,width:62}],
  ['Pads','score','Low strings',.05,{attack:35,release:65,space:42,width:77}],
  ['Guitar','nylon','Nylon pluck',2.8,{tone:64,space:18}],
  ['Guitar','clean','Clean electric',1.4,{tone:66,delay:19}],
  ['Guitar','mute','Palm mute',8,{release:6,drive:13}],
  ['Textures','grain','Grain cloud',.19,{attack:12,release:72,space:46,width:78}],
  ['Textures','chip','8-bit square',.1,{release:2,space:0,width:0}],
  ['Textures','grit','Broken radio',.85,{drive:76,warm:27,delay:14}],
  ...Object.entries({jungle:'Breakbeat',dnb:'Roller',trap:'Trap',drill:'Drill',house:'House',techno:'Industrial',boom:'Boom bap',lofi:'Dust',phonk:'Phonk'}).map(([id,name])=>['Drums',id,name,0,{space:3,width:6,tone:97}])
];
export const instruments = Object.fromEntries(catalogue.map(([group,id,name,decay,settings])=>[id,{group,name,decay,settings}]));
const genres = { jungle:['hammer','mist','reese'],dnb:['pluck','score','reese'],trap:['bell','sun','eight'],drill:['pluck','score','eight'],lofi:['dust','tines','finger'],boom:['nylon','organ','finger'],phonk:['bell','grit','eight'],techno:['lead','sun','acid'],house:['saw','hammer','sub'] };
export function suggested(role,genre) {
  if(role==='drums')return Object.hasOwn(genres,genre)?genre:'boom';
  if(role==='pad')return 'mist';
  return (genres[genre]||['tines','sun','sub'])[role==='bass'?2:role==='chords'?1:0];
}
export function preset(id) {
  return {id,...defaults,...instruments[id]?.settings};
}
const clamp = (n,l,h)=>Math.max(l,Math.min(h,n));
export function cleanSound(input,role) {
  if(!input || typeof input.id!=='string')return;
  const sampled=input.id==='sample';
  if(!sampled && !Object.hasOwn(instruments,input.id))return;
  if((role==='drums')!==(sampled?!!input.drums:instruments[input.id]?.group==='Drums'))return;
  const sound=preset(input.id);
  for(const key of Object.keys(defaults))if(Number.isFinite(input[key]))sound[key]=clamp(Math.round(input[key]),0,100);
  if(typeof input.name==='string')sound.name=input.name.slice(0,56);
  if(sampled){
    if(input.drums){sound.drums=true;if(input.zones?.length!==6)throw Error('A sampled kit needs six slots.');}
    sound.name=String(input.name||'Sample').slice(0,56);
    sound.zones=validateZones(input.zones);
  }
  return sound;
}

export function encodePCM(data) {
  const b=new Uint8Array(data.length*2);
  for(let i=0;i<data.length;i++){
    const n=Math.round(clamp(data[i],-1,1)*32767);
    b[2*i]=n&255;b[2*i+1]=n>>8;
  }
  let raw='';
  for(let i=0;i<b.length;i+=16384)raw+=String.fromCharCode(...b.subarray(i,i+16384));
  return btoa(raw);
}
export function decodePCM(text) {
  const raw=atob(text);
  return Float32Array.from({length:raw.length/2},(_,i)=>((raw.charCodeAt(2*i+1)<<24 | raw.charCodeAt(2*i)<<16)>>16)/32768);
}
export function validateZones(zones){
  if(!Array.isArray(zones)||!zones.length||zones.length>32)throw Error('Choose a bank with 1 to 32 sample regions.');
  let bytes=0;
  return zones.map(z=>{
    const {lo,hi,root,loop=0,pcm}=z;
    if(![lo,hi,root,loop].every(Number.isInteger)||lo<0||hi>127||hi<lo||root<0||root>127||
      typeof pcm!=='string'||(bytes+=pcm.length)>1200000||pcm.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(pcm))
      throw Error('Invalid sample region or bank over 1.2 MB. Use shorter samples.');
    const length=pcm.length*3/8-(pcm.endsWith('==') ? 1 : pcm.endsWith('=') ? .5 : 0);
    if(!Number.isInteger(length)||length<16||loop<0||loop>length-8)throw Error('Invalid sample loop or PCM length.');
    return {lo,hi,root,loop,pcm};
  });
}

const tau=2*Math.PI;
function wave(id,root){
  const hz=440*2**((root-69)/12);
  const frames=Math.round(RATE*Math.round(hz*1.35)/hz);
  const loop=Math.round(RATE*Math.round(hz*.65)/hz);
  const pcm=new Float32Array(frames);
  const {sin,exp}=Math;
  const harmonics=Math.min(18,Math.floor(RATE*.44/hz));
  const table=new Float32Array(2048),pulse=new Float32Array(2048);
  for(let i=0;i<table.length;i++)for(let h=1;h<=harmonics;h++){
    const a=sin(tau*i*h/table.length)/h;
    table[i]+=a*.58;
    if(h%2)pulse[i]+=a;
  }
  for(let i=0;i<frames;i++){
    const t=i/RATE,p=t*tau*hz, hit=exp(-11*t),sn=sin(p),two=sin(p*2),three=sin(p*3);
    const idx=Math.floor(i*hz/RATE*2048)&2047, saw=table[idx],square=pulse[idx];
    let x;
    switch(id){
      case 'tines':x=sin(p+1.6*hit*sin(2*p))+.19*two*exp(-2*t);break;
      case 'dust':x=.8*sin(p+.7*sin(3*p)*hit)+.26*two+.15*saw;break;
      case 'organ':x=.72*sn+.42*two+.24*three+.19*sin(4*p)+.24*hit*sin(6*p);break;
      case 'hammer':x=.8*sn+.47*two+.29*three+.24*sin(4.01*p)*exp(-4*t)+.26*saw*hit;break;
      case 'sub':x=sn+.12*two;break;
      case 'eight':x=sin(p+2.9*(1-exp(-72*t)))+.22*hit*three;break;
      case 'reese':x=.62*saw+.58*sn-.18*square;break;
      case 'acid':x=.6*saw+.47*sin(p+3.1*exp(-6*t)*sin(3*p));break;
      case 'finger':x=.8*sn+.38*two+.32*square*hit+.21*three*exp(-5*t);break;
      case 'saw':x=saw;break;
      case 'lead':x=.72*square+.35*two;break;
      case 'pluck':x=.8*sn+.41*three+.49*hit*sin(p*6);break;
      case 'bell':x=sin(p+2.2*exp(-4*t)*sin(p*2.7))+.21*sin(p*4.15);break;
      case 'mist':x=.7*sn+.24*three+.27*sin(p*2+.6*sin(4*t));break;
      case 'sun':x=.56*saw+.47*sn+.18*two;break;
      case 'score':x=.6*saw+.32*square+.15*sin(p*2+.23*sin(27*t));break;
      case 'nylon':x=.84*sn+.36*two+.3*three*exp(-4*t)+.38*hit*saw;break;
      case 'clean':x=.7*sn+.28*two+.36*square+.15*sin(5*p)*exp(-6*t);break;
      case 'mute':x=.69*square+.36*sn+.21*three;break;
      case 'grain':x=0;for(let g=0;g<4;g++)x+=.42*sin(p*(g+1)+g)*(.5-.5*Math.cos(tau*((t*(6+g)+g*.25)%1)));break;
      case 'chip':x=Math.round(square*4)/4;break;
      case 'grit':x=Math.round(6*sin(p+2*saw))/6;break;
      default:throw Error('Unknown voice');
    }
    pcm[i]=x*.38;
  }
  // Seamless sustain even for inharmonic partials.
  for(let i=0;i<128;i++){const a=i/128;pcm[frames-128+i]=pcm[frames-128+i]*(1-a)+pcm[loop-128+i]*a;}
  return {root,loop,pcm:encodePCM(pcm)};
}
const cache=new Map();
export function synthBank(id){
  if(!cache.has(id)){
    const roots=instruments[id].group==='Bass'?[31,43,55]:[48,60,72,84];
    cache.set(id,roots.map((root,i)=>({...wave(id,root),lo:i?root-6:0,hi:i===roots.length-1?127:root+5})));
  }
  return cache.get(id);
}
export function params(sound){
  const s=sound;
  return [.002+s.attack*.006,.012+s.release*.012,instruments[s.id]?.decay||0, s.detune*.0002, s.glide*.003, s.space/100,s.delay/100,s.width/100];
}
const prepared=new Map();
export function shape(s,zones) {
  const key=s.id==='sample'?null:[s.id,s.tone,s.warm,s.drive].join('/');
  if(key && prepared.has(key))return prepared.get(key);
  const a=.035+.965*(s.tone/100)**2,d=1+4*s.drive/100;
  const result=zones.map(z=>{
    const data=decodePCM(z.pcm);
    let low=0;
    for(let i=0;i<data.length;i++){
      low+=a*(data[i]-low);
      data[i]=Math.tanh((low+s.warm*.004*low*low)*d)/Math.sqrt(d);
    }
    const pcm=encodePCM(data);
    return {...z,pcm,data:decodePCM(pcm)};
  });
  if(key){
    if(prepared.size>=16)prepared.delete(prepared.keys().next().value);
    prepared.set(key,result);
  }
  return result;
}

function read(data,loop,p){
  if(p>=data.length){
    if(!loop)return 0;
    p=loop+(p-loop)%(data.length-loop);
  }
  const i=Math.floor(p);
  return data[i]+((data[i+1]??(loop?data[loop]:0))-data[i])*(p-i);
}
export function playTone(out,rate,start,end,zone,settings,note,seconds,from,drums){
  if(!zone)return;
  const [attack,release,decay,detune,glide]=settings;
  const {data,root,loop}=zone;
  const step=RATE/rate*(drums?1:2**((note.pitch-root)/12));
  const slide=!drums && glide ? 2**((from-note.pitch)/12)-1:0;
  let p=0;
  const len=Math.min(end-start,Math.ceil(drums?data.length/step:(seconds+release)*rate));
  const level=note.velocity/112;
  for(let i=0;i<len;i++){
    const t=i/rate;
    const env=drums?1:Math.min(1,t/attack,(seconds+release-t)/release)*Math.exp(-decay*t);
    let x=read(data,loop,p);
    if(detune)x=.58*x+.42*read(data,loop,p*(1+detune));
    out[start+i]+=x*env*level;
    p+=step*(1+(slide && t<glide?slide*(1-t/glide):0));
  }
}
export function ambience(data,rate,settings,right){
  const [,,,,,space,delay,width]=settings;
  const taps=[.019,.037,.061,.097,.149,.223,.32,.48].map(t=>Math.round(rate*t));
  for(let i=data.length-1;i>=0;i--){
    let wet=0,side=0;
    for(let j=0;j<taps.length;j++){
      const index=i-taps[j];
      if(index<0)break;
      const tap=data[index]*(j===0 ? .34 : j<6 ? space*.29 : delay*(j===6 ? .54 : .28));
      if(j)wet+=tap;
      side+=(j%2?-1:1)*tap;
    }
    if(right)right[i]=data[i]+wet-side*width;
    data[i]+=wet+(right?side*width:0);
  }
}
