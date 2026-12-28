import { instruments, knobs, suggested, preset, cleanSound } from './tones.mjs';
import { unpack, importSounds } from './sampler.mjs';
import { makeSource } from './wav.mjs';

export function initLibrary({context,update,post,hasBreak,hasKit,route}){
  const el=id=>document.getElementById(id);
  const target=el('sound-track'),find=el('sound-find'),list=el('sound-list');
  const message=text=>{el('sound-status').textContent=text;};
  let project, audition;
  const entries=Object.entries(instruments).map(([id,info])=>({group:info.group,label:info.name,sound:preset(id),drums:info.group==='Drums'}));
  const track=()=>project?.tracks[+target.value];
  const chosen=()=>list.value===''?null:entries[+list.value];
  const name=s=>s.name||instruments[s.id]?.name;
  function refresh(prefer){
    const match=find.value.trim().toLowerCase(),part=track();
    const groups=new Map();
    const old=list.value;
    list.replaceChildren();
    entries.forEach(({group,label,drums},i)=>{
      if((part&&drums!==(part.role==='drums'))||!(group+' '+label).toLowerCase().includes(match))return;
      if(!groups.has(group)){
        const opt=document.createElement('optgroup');
        opt.label=group;groups.set(group,opt);list.append(opt);
      }
      groups.get(group).append(new Option(label,String(i)));
    });
    const wanted=prefer??old;
    if(Array.from(list.options).some(o=>o.value===String(wanted)))list.value=String(wanted);
    const blocked=part?.role==='drums' && hasBreak();
    el('sound-apply').disabled=!chosen()||!part||blocked;
    el('sound-auto').disabled=!part||blocked;
    el('audition').disabled=!chosen();
    el('sound-count').textContent=entries.length+' sounds';
  }
  function controls(){
    const part=track(),s=part?.sound;
    const panel=el('tone-controls');
    panel.replaceChildren();
    if(!s||part.role==='drums'&&hasBreak())return;
    for(const [key,title] of Object.entries(knobs)){
      if(part.role==='drums'&&['attack','release','glide'].includes(key))continue;
      const label=document.createElement('label'),bar=document.createElement('input'),text=document.createElement('strong');
      bar.type='range';bar.min=0;bar.max=100;bar.value=s[key];
      bar.oninput=()=>{text.textContent=title+' · '+bar.value;};
      bar.oninput();
      bar.onchange=()=>apply({...part.sound,[key]:+bar.value},false);
      label.append(text,bar);panel.append(label);
    }
  }
  function describe(){
    const t=track();
    if(!t)return;
    const extra=t.role==='drums'&&hasBreak()?'Synced WAV break owns this track.':
      route(+target.value)?'External routing is on. Choose Beat Buddy in Instruments for native playback.':
      t.role==='drums'&&hasKit()?'Imported hits override matching pads.':'';
    message(t.name+' · '+name(t.sound)+'  '+extra);
  }
  function apply(sound,reset=true){
    const part=track();
    if(!part)return;
    const previous=part.sound;
    try{
      part.sound=cleanSound(sound,part.role);
      if(!part.sound)throw Error('Choose a matching instrument.');
      update(+target.value);
      describe();
      if(reset)controls();
    }catch(error){part.sound=previous;controls();message(error.message);}
  }
  function selectTrack(){
    find.value='';
    const current=track()?.sound;
    if(current&&!entries.some(e=>e.label===name(current)))entries.push({label:name(current),group:'Project',sound:current,drums:track().role==='drums'});
    refresh(current?entries.findIndex(e=>e.label===name(current)):0);
    controls();describe();
  }
  function sync(value){
    project=value;
    const index=+target.value;
    for(const t of value.tracks)t.sound??=preset(suggested(t.role,value.genre));
    target.replaceChildren(...value.tracks.map((t,i)=>new Option(t.name,String(i))));
    target.value=String(Math.min(index,value.tracks.length-1));
    selectTrack();
  }
  function add(group,sounds,focus=false){
    if(!sounds.length)return;
    if(entries.length+sounds.length>180)throw Error('Library full. Reopen Studio before adding more.');
    const first=entries.length;
    for(const sound of sounds)entries.push({label:name(sound),group,sound,drums:!!sound.drums});
    if(focus){
      find.value='';
      const match=project?.tracks.findIndex(t=>(t.role==='drums')===entries[first].drums);
      if(match>=0&&(track().role==='drums')!==entries[first].drums){target.value=String(match);controls();}
      refresh(first);
      message(match===-1?'Add a matching track to use these sounds.':group+' · '+sounds.length+' added. Choose a sound, then Use on track.');
    }else refresh();
  }
  el('sound-apply').onclick=()=>apply(chosen().sound);
  el('sound-auto').onclick=()=>{apply(preset(suggested(track().role,project.genre)));selectTrack();};
  target.onchange=selectTrack;
  find.oninput=()=>refresh();
  el('audition').onclick=async()=>{
    try{
      let pick=chosen();
      if(track() && pick.label===name(track().sound))pick={...pick,sound:track().sound};
      const ctx=context();
      await ctx.resume();
      audition?.stop();
      const bass=instruments[pick.sound.id]?.group==='Bass';
      const pitches=pick.drums?[36,38,42,46]:[bass?40:60];
      const part={role:pick.drums?'drums':'melody',sound:pick.sound,
        notes:pitches.map((pitch,i)=>({pitch,startBeat:i*.65,durationBeats:2,velocity:104}))};
      audition=makeSource(ctx,{bars:1,bpm:120},part,{});
      const volume=ctx.createGain();volume.gain.value=.56;
      audition.connect(volume).connect(ctx.destination);audition.start();
    }catch(e){message(e.message);}
  };
  function choose(names){
    const dialog=el('sf-choice'),voices=el('sf-voices');
    voices.replaceChildren(...names.map((n,i)=>new Option(n,String(i))));
    dialog.returnValue='';
    return new Promise(resolve=>{
      dialog.onclose=()=>resolve(dialog.returnValue==='add'?+voices.value:null);
      dialog.showModal();
    });
  }
  for(const id of ['sound-file','sound-folder'])el(id).onchange=async e=>{
    const files=[...e.target.files];e.target.value='';
    try{
      if(!files.length)return;
      const sfz=files.filter(f=>/\.sfz$/i.test(f.name));
      if(sfz.length>1){
        const index=await choose(sfz.map(f=>f.name));
        if(index===null)return;
        files.unshift(sfz[index]);
      }
      const selected=sfz.length?[files.find(f=>/\.sfz$/i.test(f.name)),...files.filter(f=>/\.wav$/i.test(f.name))]:files;
      add('Imported',await importSounds(selected,context,el('root-key').value,choose),true);
    }catch(error){message(error.message);}
  };
  target.add(new Option('Browse all','0'));
  refresh(0);
  fetch('/essentials.json').then(r=>r.json()).then(data=>add('Recorded',unpack(data))).catch(()=>message('Could not read the recorded instruments. Reinstall the full Studio.'));
  for(const name of ['Breakbeat','Underground','After-Hours','Organic','Dreamscape']){
    const button=document.createElement('button');
    el('sound-packs').append(button);
    async function get(download){
      button.disabled=true;button.textContent=download?'Downloading…':name;
      try{
        const result=await post('/api/sounds',{name,download});
        if(result.installed){
          add(name,unpack(result.pack),download);
          button.textContent='✓ '+name;
          return;
        }
      }catch(error){if(download)message(error.message);}
      button.disabled=false;button.textContent='↓ '+name;
    }
    button.onclick=()=>get(true);
    button.disabled=true;button.textContent=name;
    button.load=()=>get(false);
  }
  let checked=false;
  el('library').ontoggle=async()=>{
    if(checked||!el('library').open)return;
    checked=true;
    for(const button of el('sound-packs').children)await button.load();
  };
  return {sync};
}
