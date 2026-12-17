// SPDX-License-Identifier: GPL-3.0-or-later
import { $, label, button, el } from './ui.mjs';
import { SessionTimer, cleanLink } from './utilities.mjs';
import { clock, clamp } from './prompt.mjs';
import { micOptions } from './audio.mjs';

export function mountTools({api,state,save,write,insert,newPage,insertSnippet,toast,ask,importData,mod,failure}) {
  const timer=new SessionTimer();
  let kind='timer', visible='studio';
  const now=()=>Date.now()/1000;
  const bounded=(id,low,high)=>clamp(Math.round(Number($(id).value)||low),low,high);
  const reading=()=>timer.active ? timer.read(now()) : (kind==='stopwatch'?0:60*bounded(kind==='focus'?'focusMinutes':'minutes',1,180));
  function timerText(){
    if(!timer.active)return '';
    const seconds=reading();
    return timer.complete?'Time’s up':clock(kind==='stopwatch'?Math.floor(seconds):seconds);
  }
  function clockFace(){
    const display=timerText();
    $('timerBadge').textContent=timer.complete?'Done':display;
    $('timerDisplay').textContent=clock(kind==='stopwatch'?Math.floor(reading()):reading());
    $('timePhase').textContent=timer.complete?(timer.canAdvance?'Interval complete':'Finished'):
      kind==='timer'?'Countdown':kind==='stopwatch'?'Stopwatch':
      !timer.active?'Focus':timer.phase==='focus'?'Focus · '+(timer.focuses+1)+' / '+timer.total:
      timer.phase==='long'?'Long break':'Short break';
    $('startTimer').textContent=timer.running?'Pause':timer.paused!==null?'Resume':timer.canAdvance?'Next interval':timer.complete?'Restart':'Start';
    $('timeOptions').hidden=kind!=='timer';$('cycleOptions').hidden=kind!=='focus';
    document.querySelectorAll('[data-kind]').forEach(b=>{
      b.classList.toggle('selected',b.dataset.kind===kind);b.disabled=timer.active;
    });
    document.querySelectorAll('#timeOptions button,#timeOptions input,#cycleOptions input').forEach(b=>b.disabled=timer.active);
  }
  document.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{kind=b.dataset.kind;clockFace();});
  document.querySelectorAll('[data-mins]').forEach(b=>b.onclick=()=>{$('minutes').value=b.dataset.mins;clockFace();});
  for(const id of ['minutes','focusMinutes','breakMinutes','rounds'])$(id).oninput=clockFace;
  $('startTimer').onclick=()=>{
    const t=now();
    if(timer.canAdvance)timer.next(t);
    else if(timer.running)timer.pause(t);
    else if(timer.paused!==null)timer.resume(t);
    else {timer.reset();timer.start(kind,bounded('minutes',1,180),t,
      {work:bounded('focusMinutes',1,180),short:bounded('breakMinutes',1,60),total:bounded('rounds',1,24)});}
    clockFace();
  };
  $('resetTimer').onclick=()=>{timer.reset();clockFace();};
  setInterval(()=>{if(timer.tick(now())){toast('Timer complete.');void api.notify('Timer complete.');}
    if(timer.active||visible==='timer')clockFace();},400);

  function refreshNotes(){
    const data=state();$('noteList').replaceChildren();
    data.notes.forEach((n,i)=>$('noteList').append(new Option(n.trim().split('\n')[0].slice(0,60)||'Note '+(i+1),String(i))));
    $('noteList').value=String(data.currentNote);$('note').value=data.notes[data.currentNote];
  }
  $('noteList').onchange=()=>{state().currentNote=Number($('noteList').value);save();refreshNotes();};
  $('note').oninput=()=>{
    const index=state().currentNote;const n=state().notes[index]=$('note').value;
    $('noteList').options[index].text=n.trim().split('\n')[0].slice(0,60)||'Note '+(index+1);
    save();
  };
  $('newNote').onclick=()=>{
    if(state().notes.length>=100)return toast('The notebook can hold up to 100 notes.');
    state().notes.push('');state().currentNote=state().notes.length-1;refreshNotes();$('note').focus();save();
  };
  $('removeNote').onclick=()=>ask('Remove note?','This removes this note from your local workspace.','Remove note',()=>{
    const data=state();data.notes.splice(data.currentNote,1);if(!data.notes.length)data.notes.push('');
    data.currentNote=Math.max(0,data.currentNote-1);refreshNotes();save();
  });
  $('noteToScript').onclick=()=>newPage($('note').value,$('noteList').selectedOptions[0].text);
  $('saveNote').onclick=()=>write('note',$('note').value);
  const empty=message=>el('p','empty',message);
  function result(title,sub,buttons){
    const item=el('div','result'),info=el('div','info');info.title=title;
    info.append(el('strong','',title),el('small','',sub));item.append(info,...buttons);return item;
  }
  const mini=(txt,fn)=>button(txt,null,fn,'mini',txt);
  const trash=fn=>button('Remove','Trash2',fn);
  let editIndex=-1;
  function clearForm(){editIndex=-1;$('snippetForm').reset();$('cancelEdit').hidden=true;$('addSnippet').textContent='Save snippet';}
  function refreshSnippets(){
    const entries=state().snippets,box=$('snippetList');box.replaceChildren();
    if(!entries.length)box.append(empty('Create your first shortcut above.'));
    entries.forEach((s,i)=>{
      const edit=button('Edit snippet','Pencil',()=>{
        editIndex=i;$('snippetName').value=s.name;$('trigger').value=s.trigger;$('snippetBody').value=s.replacement;
        $('cancelEdit').hidden=false;$('addSnippet').textContent='Update snippet';$('snippetName').focus();
      });
      const remove=trash(()=>ask('Remove snippet?','The shortcut will disappear from this workspace.','Remove shortcut',()=>{
        entries.splice(i,1);clearForm();refreshSnippets();save();
      }));
      box.append(result(s.name+'   ·   '+s.trigger,s.replacement,[mini('Insert',()=>insertSnippet(s)),edit,remove]));
    });
  }
  $('cancelEdit').onclick=clearForm;
  $('snippetForm').onsubmit=e=>{
    e.preventDefault();const name=$('snippetName').value.trim(),trigger=$('trigger').value.trim(),replacement=$('snippetBody').value;
    const entries=state().snippets;
    if(!name||!trigger||/\s/.test(trigger)||!replacement.trim())return toast('Use a name, a trigger without spaces, and text to insert.');
    if(entries.some((s,i)=>s.trigger===trigger&&i!==editIndex))return toast('That shortcut is already in use.');
    if(editIndex===-1&&entries.length>=300)return toast('The library can hold up to 300 snippets.');
    entries[editIndex===-1?entries.length:editIndex]={name,trigger,replacement,enabled:true};
    clearForm();refreshSnippets();save();toast('Snippet saved.');
  };
  const files=[];
  function shelf() {
    const box=$('files');box.replaceChildren();
    if(!files.length)box.append(empty('Your shelf is empty.'));
    files.forEach((f,i)=>{
      const btns=[button('Reveal in folder','FolderOpen',()=>api.shelf(f.id,'reveal')),
        trash(async()=>{await api.shelf(f.id,'remove');files.splice(i,1);shelf();})];
      if(/\.(md|pptx|textream|txt)$/i.test(f.label))btns.unshift(mini('Import',async()=>{
        const {name,data}=await api.shelf(f.id,'import');importData(name,data);
      }));
      box.append(result(f.label,(f.size/1024).toFixed(1)+' KB',btns));
    });
  }
  $('pickShelf').onclick=async()=>{
    if(files.length>=32)return toast('Remove a shelf item first. The limit is 32.');
    files.push(...await api.pickFiles());shelf();
  };
  const clips=[];
  let last='',watcher;
  function displayClips(){
    const items=clips.filter(c=>c.text.toLowerCase().includes($('searchClip').value.toLowerCase()));
    const box=$('clipList');box.replaceChildren();
    if(!items.length)box.append(empty(clips.length?'No matching clips.':'No clips captured.'));
    items.sort((a,b)=>Number(b.pin)-Number(a.pin)).forEach(c=>{
      box.append(result(c.text.slice(0,200),c.text.length+' characters',[
        mini('Insert',()=>insert(c.text)),button('Copy text','Copy',()=>api.copy(c.text)),
        button(c.pin?'Unpin':'Pin',c.pin?'PinOff':'Pin',()=>{c.pin=!c.pin;displayClips();}),
        trash(()=>{clips.splice(clips.indexOf(c),1);displayClips();})]));
    });
  }
  function addClip(text){
    if(!text.trim())return;
    const old=clips.find(c=>c.text===text);if(old)clips.splice(clips.indexOf(old),1);
    if(clips.length>=20){const index=clips.findLastIndex(c=>!c.pin);if(index<0)return;clips.splice(index,1);}
    clips.unshift(old||{text,pin:false});if(visible==='clips')displayClips();
  }
  $('history').onchange=async()=>{
    clearInterval(watcher);
    if(!$('history').checked){last='';clips.length=0;displayClips();return;}
    last=await api.readClipboard();
    if(!$('history').checked){last='';return;}
    watcher=setInterval(async()=>{
      const t=await api.readClipboard();
      if($('history').checked&&t!==last){last=t;addClip(t);}
    },850);
  };
  $('pasteClip').onclick=async()=>{const text=await api.readClipboard();if(!text.trim())toast('No text on the clipboard.');addClip(text);};
  $('clearClips').onclick=()=>{clips.length=0;displayClips();};
  $('searchClip').oninput=displayClips;
  $('dirtyLink').oninput=()=>{
    const cleaned=cleanLink($('dirtyLink').value);
    $('cleanLink').value=cleaned?.url||'';
    $('linkReason').textContent=!cleaned?'Enter an HTTP or HTTPS URL.':cleaned.removed.length?'Removed: '+cleaned.removed.join(', '):'No known tracking parameters.';
    $('copyLink').disabled=$('insertLink').disabled=!cleaned;
  };
  $('copyLink').onclick=async()=>{await api.copy($('cleanLink').value);toast('Clean link copied.');};
  $('insertLink').onclick=()=>insert($('cleanLink').value);

  const history={cpu:[],mem:[]};
  function chart(key,n,color){
    const values=history[key];values.push(n);if(values.length>60)values.shift();
    const node=$(key+'Chart'),ctx=node.getContext('2d'),w=node.width,h=node.height;
    ctx.clearRect(0,0,w,h);
    ctx.strokeStyle='#ffffff0d';ctx.lineWidth=1;
    for(let i=0;i<4;i++){ctx.beginPath();ctx.moveTo(0,i*h/4);ctx.lineTo(w,i*h/4);ctx.stroke();}
    ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=3;ctx.lineJoin='round';
    const first=w-(values.length-1)*w/59;
    values.forEach((v,i)=>ctx.lineTo(first+i*w/59, h-4-(h-8)*v/100));ctx.stroke();
    ctx.lineTo(w,h);ctx.lineTo(first,h);ctx.fillStyle=color+'20';ctx.fill();
  }
  const gb=n=>(n/1073741824).toFixed(1)+' GB';
  async function sample(){
    const stats=await api.metrics(),pct=100*stats.used/stats.memory;
    $('cpu').textContent=stats.cpu===null?'—':stats.cpu+'%';
    $('mem').textContent=Math.round(pct)+'%';$('memLabel').textContent=gb(stats.used)+' of '+gb(stats.memory);
    $('cores').textContent=stats.cores+' logical cores · 2 min history';
    $('up').textContent=Math.floor(stats.uptime/3600)+'h '+Math.floor(stats.uptime/60)%60+'m';
    $('disk').textContent=stats.free===null?'Unavailable':gb(stats.free);
    $('diskLabel').textContent=stats.size?'of '+gb(stats.size)+' total':'No disk statistics';
    if(stats.cpu!==null)chart('cpu',stats.cpu,'#b9a6fc');chart('mem',pct,'#83dfbb');
  }
  void sample();setInterval(sample,2000);

  let stream, mic,recorder,take=null,dirty=false,bytes=0;
  function closeCamera(){
    if(recorder&&recorder.state!=='inactive')recorder.stop();
    stream?.getTracks().forEach(t=>t.stop());mic?.getTracks().forEach(t=>t.stop());
    stream=mic=null;$('video').srcObject=null;
    $('cameraEmpty').hidden=false;$('cameraDot').hidden=true;$('openCamera').textContent='Enable camera';$('record').disabled=true;
  }
  $('openCamera').onclick=async()=>{
    if(stream)return closeCamera();
    try{
      $('openCamera').disabled=true;
      stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720}},audio:false});
      $('video').srcObject=stream;$('cameraEmpty').hidden=true;$('cameraDot').hidden=false;
      $('openCamera').textContent='Turn camera off';$('record').disabled=false;
      stream.getVideoTracks()[0].onended=closeCamera;
    }catch(e){toast('Camera unavailable. Check device access in system settings.');}
    finally{$('openCamera').disabled=false;}
  };
  async function record(){
    if(!stream)return;
    if(recorder?.state==='recording'){recorder.stop();return;}
    try{
      $('record').disabled=true;
      mic=await navigator.mediaDevices.getUserMedia({audio:micOptions,video:false});
      if(!stream){closeCamera();return;}
      const tracks=new MediaStream([...stream.getVideoTracks(),...mic.getAudioTracks()]);
      recorder=new MediaRecorder(tracks,{mimeType:'video/webm',videoBitsPerSecond:2800000});
      const chunks=[];bytes=0;
      recorder.ondataavailable=e=>{
        if(e.data.size){chunks.push(e.data);bytes+=e.data.size;}
        if(bytes>200*1024*1024&&recorder.state==='recording')recorder.stop();
      };
      recorder.onstop=()=>{
        mic?.getTracks().forEach(t=>t.stop());mic=null;
        take=new Blob(chunks,{type:'video/webm'});dirty=take.size>0;
        $('saveMovie').disabled=!dirty;$('recordStatus').hidden=true;
        $('record').textContent='Record with mic';$('record').disabled=!stream;
        toast(dirty?'Take ready. Save your WebM before quitting.':'No data was recorded.');
      };
      recorder.start(1000);$('recordStatus').textContent='Recording · camera + microphone';$('recordStatus').hidden=false;
      $('record').textContent='Stop recording';$('saveMovie').disabled=true;
    }catch(e){mic?.getTracks().forEach(t=>t.stop());mic=null;toast('Recording unavailable. Check microphone access and try again.');}
    finally{$('record').disabled=!stream;}
  }
  $('record').onclick=()=>{if(dirty&&recorder?.state!=='recording')ask('Replace the unsaved take?','Save first to keep both recordings.','Record a new take',()=>{dirty=false;void record();});else void record();};
  $('saveMovie').onclick=async()=>{if(!take)return;if(await write('movie',new Uint8Array(await take.arrayBuffer())))dirty=false;};
  window.addEventListener('unload',closeCamera);
  const option=macAlt(mod);
  const options=[['Quick actions',mod+' + K'],['Open / export',mod+' + O / S'],
    ['Start or pause',mod+' + Enter'],['Global play / pause',option+' + Space'],
    ['Global previous / next sentence',option+' + ← / →'],['Global stop',option+' + Esc'],
    ['Reader · pause / exit','Space / Esc'],['Reader · previous / next sentence','← / →'],
    ['Reader · previous / next word','Shift + ← / →'],['Reader · move a screen','Page Up / Down'],
    ['Reader · speed / mirror','↑ ↓ / M']];
  for(const [what,key] of options){const row=el('div');row.append(what,el('kbd','',key));$('hotkeys').append(row);}
  function enter(tab){
    visible=tab;
    if(tab==='timer')clockFace();if(tab==='notes')refreshNotes();
    if(tab==='shelf')shelf();if(tab==='clips')displayClips();
    if(tab==='snippets'){clearForm();refreshSnippets();}
  }
  return {timerText,enter,isRecording:()=>recorder?.state==='recording'};
}
function macAlt(mod){return mod==='⌘'?'⌘ + ⌥':'Ctrl + Alt';}

