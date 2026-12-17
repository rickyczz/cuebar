// SPDX-License-Identifier: GPL-3.0-or-later
import { $, label, icon, button, el, decorate, renderWords, styleFor } from './ui.mjs';
import { parseScript, navigate, SpeechFollower, clock, clamp, MAX_SCRIPT } from './prompt.mjs';
import { defaults, colors, validate, welcome } from './workspace.mjs';
import { ReaderMic } from './audio.mjs';
import { readFile } from './imports.mjs';
import { snippetMatch, expand } from './utilities.mjs';
import { mountTools } from './tools.mjs';

decorate();
const api=window.cuebar;
const system=await api.system();
const mod=system.mac?'⌘':'Ctrl';
$('shortcut').textContent=mod+' K';
$('version').textContent=system.version;
const KEY='cuebar.workspace.v1';
let prefsTimer, toastTimer, state, live=null, screens=system.screens, currentTab='studio';
let position=0, parsed=parseScript(''), tools, bootError;
try{state=localStorage.getItem(KEY) ? validate(JSON.parse(localStorage.getItem(KEY))) : welcome();}
catch (e) { state=welcome();bootError=e; }
const page=()=>state.pages[state.page];
const s=()=>state.settings;
function toast(message){
  $('toast').textContent=message;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4800);
}
function failure(e) { toast(e?.message||'That action was unavailable.'); }
function persist(){
  clearTimeout(prefsTimer);
  try {
    if(bootError)throw Error('Back up this workspace before replacing unreadable data.');
    const data=JSON.stringify(state);
    if(data.length>3500000)throw Error('Workspace is full. Export your pages before removing content.');
    localStorage.setItem(KEY,data);label($('saveState'),'Check','Saved locally',13);return true;
  } catch(e){$('saveState').textContent='Unsaved';failure(e);return false;}
}
function save(){
  clearTimeout(prefsTimer);$('saveState').textContent='Saving…';prefsTimer=setTimeout(persist,280);
}
window.addEventListener('beforeunload',e=>{
  if(!persist()||tools?.isRecording()){e.preventDefault();e.returnValue=false;}
});
window.addEventListener('unhandledrejection',e=>{failure(e.reason);console.error(e.reason);});
if(bootError)failure(bootError);

function modal(title,items,description='') {
  const box=$('dialogContents'),dlg=$('dialog');
  box.replaceChildren(el('h2','',title));
  if(description)box.append(el('p','',description));
  for(const [text,name,action,cls] of items)box.append(button(text,name,()=>{
    dlg.close();action();
  },cls||'',text));
  if(!dlg.open)dlg.showModal();
}
function ask(title,description,yes,action){
  modal(title,[[yes,'Check',action,'danger'],['Cancel','X',()=>{}]],description);
}
$('dialog').onclick=e=>{if(e.target===$('dialog'))$('dialog').close();};
function go(tab){
  if(tab==='commands'){palette();return;} if(tab==='open'){openFile();return;}if(tab==='save'){exportMenu();return;}
  const nav=document.querySelector('[data-tab="'+tab+'"]');
  if (!nav)return;
  currentTab=tab;
  document.querySelectorAll('[data-tab]').forEach(n=>n.classList.toggle('selected',n===nav));
  document.querySelectorAll('.view').forEach(n=>n.classList.toggle('active',n.id===tab));
  $('heading').textContent=nav.firstChild.nextSibling?.textContent?.trim() || nav.textContent.trim();
  $('jumpBack').hidden=tab==='studio';$('studioActions').hidden=tab!=='studio';
  tools?.enter(tab);
}
document.querySelectorAll('[data-tab]').forEach(n=>n.onclick=()=>go(n.dataset.tab));
$('jumpBack').onclick=()=>go('studio');
function palette() {
  const dlg=$('dialog'),box=$('dialogContents');
  const search=el('input');search.placeholder='Search pages, tools or actions…';search.setAttribute('aria-label','Search actions');
  const items=[
    [live?'Play or pause':'Start reading','Play',()=>command('toggle')],
    ['Import script','FolderOpen',openFile],['Export script','Download',exportMenu],
    ['Add page','Plus',()=>newPage('')],
    ...Array.from(document.querySelectorAll('[data-tab]'),b=>[b.textContent.trim(),'ArrowRight',()=>go(b.dataset.tab)]),
    ...state.pages.map((p,i)=>[p.title||'Page '+(i+1),'FileText',()=>selectPage(i)]),
    ...state.snippets.map(sn=>['Insert '+sn.name,'Zap',()=>insertSnippet(sn)])
  ];
  const draw=()=>{
    const list=items.filter(([title])=>title.toLowerCase().includes(search.value.trim().toLowerCase())).slice(0,32);
    while(box.children.length>1)box.lastElementChild.remove();
    for(const [text,name,fn] of list)box.append(button(text,name,()=>{dlg.close();fn();},'',text));
    if(!list.length)box.append(el('p','','No matches'));
  };
  box.replaceChildren(search);search.oninput=draw;
  search.onkeydown=e=>{if(e.key==='Enter')box.querySelector('button')?.click();};
  draw();if(!dlg.open)dlg.showModal();search.focus();
}
$('palette').onclick=palette;api.onNavigate(go);
function paintRange(n){n.style.setProperty('--amount',100*(Number(n.value)-Number(n.min))/(Number(n.max)-Number(n.min))+'%');}
function mark(group,key,value){
  for(const b of $(group).querySelectorAll('button')){
    const selected=b.dataset[key]===value;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',selected);
  }
}
function setup() {
  mark('modes','mode',s().mode);mark('layouts','layout',s().layout);
  $('paceGroup').hidden=s().mode==='word';$('microphoneHint').hidden=s().mode==='classic';
  $('thresholdGroup').hidden=s().mode!=='voice';
  $('pace').value=s().wpm;$('wpm').textContent=s().wpm+' wpm';paintRange($('pace'));
  $('threshold').value=s().threshold;$('sensitivity').textContent=(s().threshold/1000).toFixed(3);paintRange($('threshold'));
  $('fontValue').textContent=s().font+' px';$('fontFamily').value=s().family;
  const sample=$('sample');sample.style.fontFamily=styleFor(s().family);sample.style.fontSize=clamp(s().font*.58,14,24)+'px';
  $('activeColor').style.color=s().color;
  $('liveScript').style.setProperty('--active',s().color);
  for(const k of ['keep','mirror','vertical','shield'])$(k).checked=s()[k];
  for(const k of ['width','height','opacity']){$(k).value=s()[k];$(k+'Value').textContent=s()[k]+(k==='opacity'?'%':' px');paintRange($(k));}
  for(const k of ['width','height'])$(k).disabled=s().layout==='full';
  const display=$('display');display.replaceChildren();
  for(const d of screens){display.append(new Option(d.name+(d.primary?' · Main':''),String(d.id)));}
  display.value=String(screens.find(d=>d.id===s().screen)?.id??screens.find(d=>d.primary)?.id??screens[0]?.id);
  $('swatches').replaceChildren();
  colors.forEach((color,i)=>{
    const b=button(['Lavender','Mint','Gold','Apricot','Rose','Sky','White'][i],null,()=>set('color',color),'');
    b.style.setProperty('--color',color);b.classList.toggle('selected',s().color===color);b.setAttribute('aria-pressed',s().color===color);$('swatches').append(b);
  });
}
const set=(k,v)=>{s()[k]=v;setup();counts();save();};
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>set('mode',b.dataset.mode);
for(const b of document.querySelectorAll('[data-layout]'))b.onclick=()=>set('layout',b.dataset.layout);
for(const k of ['pace','width','height','opacity','threshold'])$(k).oninput=()=>set(k==='pace'?'wpm':k,Number($(k).value));
for(const k of ['mirror','vertical','keep','shield'])$(k).onchange=()=>set(k,$(k).checked);
$('display').onchange=()=>set('screen',Number($('display').value));
$('fontFamily').onchange=()=>set('family',$('fontFamily').value);
$('larger').onclick=()=>set('font',Math.min(76,s().font+2));
$('smaller').onclick=()=>set('font',Math.max(16,s().font-2));
$('resetPrefs').onclick=()=>{state.settings={...defaults};setup();counts();save();};
api.onScreens(list=>{screens=list;setup();});
function awake({on,manual}){
  $('awake').checked=manual;$('wakeStatus').textContent=on?(manual?'On':'While reading'):'Off';
}
$('awake').onchange=async()=>awake(await api.awake($('awake').checked));api.onAwake(awake);awake(system.awake);

function tabs(){
  $('tabs').replaceChildren(...state.pages.map((p,i)=>{
    const b=button(p.title||'Untitled','FileText',()=>selectPage(i),'');
    b.append(el('span','',p.title||'Page '+(i+1)));
    b.classList.toggle('current',i===state.page);b.disabled=!!live;return b;
  }));
  $('tabs').querySelector('.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function textSyntax(){
  const raw=page().text,n=$('syntax');
  n.replaceChildren();
  let cursor=0,open=-1;
  for(let i=0;i<raw.length;i++) {
    if(raw[i]==='['&&open<0)open=i;
    if(raw[i]===']'&&open>=0){
      n.append(document.createTextNode(raw.slice(cursor,open)),el('span','',raw.slice(open,i+1)));
      cursor=i+1;open=-1;
    }
  }
  n.append(document.createTextNode(raw.slice(cursor)+'\n'));
  n.dir=$('script').dir=parsed.dir;n.scrollTop=$('script').scrollTop;
}
function counts(){
  const size=parsed.words.length;
  $('wordCount').textContent=size+' spoken word'+(size===1?'':'s');
  $('duration').textContent='≈ '+clock(size*60/s().wpm)+' at '+s().wpm+' wpm';
  $('pageCount').textContent='Page '+(state.page+1)+' / '+state.pages.length;
  $('timeEnd').textContent=clock(size*60/s().wpm);$('seek').max=Math.max(1,size);
  transport();
}
function transport(){
  $('seek').value=position;paintRange($('seek'));
  $('position').textContent=clock(position*60/s().wpm);
}
function refreshText() {
  position=0;parsed=parseScript(page().text);textSyntax();counts();
}
$('script').onscroll=()=>$('syntax').scrollTop=$('script').scrollTop;
$('script').oninput=()=>{page().text=$('script').value;refreshText();save();};
$('title').oninput=()=>{page().title=$('title').value;tabs();save();};
function idle(){
  if(live){toast('End playback before editing the script.');return false;}
  return true;
}
function bindPage(){
  $('title').value=page().title;$('script').value=page().text;$('script').scrollTop=0;
  tabs();refreshText();setup();
}
function selectPage(i){
  if(!idle())return;
  state.page=i;go('studio');bindPage();save();
}
function newPage(text='',title='') {
  if(!idle())return;
  if(state.pages.length>=500 || text.length>MAX_SCRIPT || JSON.stringify(state).length+text.length>3480000)return toast('Not enough room. Export and remove some pages.');
  state.pages.push({title:title.slice(0,80)||'Page '+(state.pages.length+1),text});selectPage(state.pages.length-1);$('script').focus();
}
function insert(text,start=$('script').selectionStart,end=$('script').selectionEnd){
  if(!idle())return;
  const editor=$('script');
  if(editor.value.length+text.length-(end-start)>MAX_SCRIPT)return toast('This page is full.');
  go('studio');editor.focus();editor.setRangeText(text,start,end,'end');editor.oninput();
}
async function insertSnippet(sn,start,end,trailing=''){
  if(!idle())return;
  const expanded=expand(sn.replacement,sn.replacement.includes('{{clipboard}}')?await api.readClipboard():'');
  insert(expanded+trailing,start,end);
}
$('script').onkeydown=e=>{
  if(e.isComposing||e.altKey||e.metaKey||e.ctrlKey||![' ','Tab','Enter'].includes(e.key))return;
  const area=e.target;if(area.selectionStart!==area.selectionEnd)return;
  const cursor=area.selectionStart;
  const sn=snippetMatch(area.value.slice(Math.max(0,cursor-64),cursor),state.snippets);
  if(!sn)return;
  e.preventDefault();void insertSnippet(sn,cursor-sn.trigger.length,cursor,{' ':' ',Enter:'\n',Tab:'\t'}[e.key]);
};
$('annotate').onclick=()=>{
  const t=$('script'),start=t.selectionStart,end=t.selectionEnd;
  insert('['+(t.value.slice(start,end)||'Pause')+']',start,end);
  if(start===end)t.setSelectionRange(start+1,start+6);
};
$('addPage').onclick=()=>newPage();
$('pageMenu').onclick=()=>modal('Page actions',[
 ['Duplicate page','Copy',()=>newPage(page().text,(page().title+' copy').slice(0,80))],
 ['Move page left','ArrowLeft',()=>movePage(-1)],['Move page right','ArrowRight',()=>movePage(1)],
 ['Make a blank script','FilePlus',()=>newPage('')],
 ['Remove page','Trash2',()=>ask('Remove this page?','This removes the page from your local workspace.','Remove page',()=>{
  state.pages.splice(state.page,1);if(!state.pages.length)state.pages.push({title:'New script',text:''});selectPage(Math.min(state.page,state.pages.length-1));
 }),'danger']]);
function movePage(n){
  const i=state.page;const j=i+n;if(j<0||j>=state.pages.length)return toast('This page is already at the edge.');
  [state.pages[i],state.pages[j]]=[state.pages[j],state.pages[i]];selectPage(j);
}
function importData(name,bytes) {
  if(!idle())return;
  const entries=readFile(name,bytes), title=name.replace(/\.[^.]+$/,'');
  const sample=welcome().pages[0],replace=state.pages.length===1&&
    ((page().title===sample.title&&page().text===sample.text)||!page().text);
  const latest=entries.map((text,i)=>({text,title:(title+(entries.length>1?' · '+(i+1):'')).slice(0,80)}));
  const start=replace?0:state.pages.length;
  state=validate({...state,page:start,pages:[...(replace?[]:state.pages),...latest]});
  selectPage(start);toast('Imported '+entries.length+' page'+(entries.length!==1?'s.':'.'));
}
async function importFile(file) {
  if(!file||!idle())return;
  if(file.size>32*1024*1024)return toast('Files must be 32 MB or smaller.');
  try{importData(file.name,new Uint8Array(await file.arrayBuffer()));}
  catch(e){failure(e);}
}
function openFile(){if(idle())$('file').click();}
$('file').onchange=e=>{void importFile(e.target.files[0]);e.target.value='';};
$('import').onclick=openFile;
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer.files[0])void importFile(e.dataTransfer.files[0]);});
async function write(kind,data){
  if(await api.saveFile(kind,data)){toast('File saved.');return true;}
  return false;
}
function exportMenu(){modal('Export script',[
  ['Current page as text (.txt)','FileText',()=>write('txt',page().text)],
  ['All pages as Textream (.textream)','Layers',()=>write('textream',JSON.stringify(state.pages.map(p=>p.text)))],
  ['Back up the whole workspace (.json)','Download',()=>write('workspace',JSON.stringify(state))]]);
}
$('export').onclick=exportMenu;
$('backup').onclick=()=>write('workspace',JSON.stringify(state));
$('restore').onclick=()=>{if(idle())$('backupFile').click();};
$('backupFile').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  if(f.size>14000000)return toast('Backup is too large.');
  try{const next=validate(JSON.parse(await f.text()));
    ask('Restore this backup?','It will replace your local pages, notes, snippets and reader settings. Existing export files are not affected.','Replace workspace',()=>{
      const old=state;state=next;bootError=null;if(!persist()){state=old;return;}bindPage();go('studio');toast('Workspace restored.');
    });
  }catch(e){failure(e);}
};
$('licenses').onclick=async()=>{if(await api.licenses())toast('Open the NOTICE folder inside the app’s resources.');};

function liveSnapshot(){
  if(!live)return;
  const listening=s().mode==='voice'&&!live.mic?.gate.active(performance.now()/1000);
  return {paused:live.paused,pos:position,elapsed:clock(Math.floor(live.elapsed)),timer:tools?.timerText()||'',
    wpm:s().wpm,mirror:s().mirror,status:live.starting?'Preparing…':live.finished?'Page complete':live.paused?'Paused':
      s().mode==='word'?'Tracking words':listening?'Waiting for voice':s().mode==='voice'?'Voice activated':'Reading'};
}
function draw(force=false) {
  if(!live)return;
  const index=clamp(Math.floor(position),0,live.tokens.length-1), prev=live.prev;
  if(index!==prev||force){
    live.tokens[prev]?.classList.remove('current');
    for(let j=Math.max(0,Math.min(index,prev));j<=Math.max(index,prev);j++)live.tokens[j]?.classList.toggle('spoken',j<index);
    live.tokens[index]?.classList.add('current');live.prev=index;
    const token=live.tokens[index],view=$('liveScript');
    if(token)view.scrollTop=token.offsetTop-view.clientHeight*.36;
  }
  const shot=liveSnapshot();transport();
  $('playLabel').textContent=shot.status;
  $('playHelp').textContent=shot.elapsed+' elapsed';
  $('led').style.background=live.paused?'var(--warn)':'var(--mint)';
  $('level').style.width=Math.min(75,Math.round((live.mic?.level||0)*720))+'px';
  if(live.external&&!live.starting)void api.update(shot);
}
function controls() {
  const reading=!!live, previewing=reading&&!live.external;
  $('liveScript').hidden=!reading;$('syntax').hidden=reading;$('script').hidden=reading;
  $('config').disabled=reading;
  for(const id of ['annotate','title','pageMenu','addPage','resetPrefs','import'])$(id).disabled=reading;
  $('stop').disabled=!reading;
  $('launch').classList.toggle('running',reading&&!previewing);
  label($('launch'),reading&&!previewing?'Square':'Play',reading&&!previewing?'End reading':'Start reading',16);
  label($('readCamera'),reading&&!previewing?'Square':'Play',reading&&!previewing?'End reading':'Start reader',16);
  label($('preview'),!reading||live.paused?'Play':'Pause','',19);
  const playTitle=!reading?'Preview in editor':live.paused?'Resume':'Pause';
  $('preview').title=playTitle;$('preview').setAttribute('aria-label',playTitle);
  $('preview').disabled=!!live?.starting;
  $('tabs').querySelectorAll('button').forEach(b=>b.disabled=reading);
}
function end(reset=false){
  if(live){
    clearInterval(live.interval);live.mic?.stop();
    if(live.external)void api.stop();live=null;
  }
  if(reset)position=0;
  $('playLabel').textContent='Ready for preview';$('playHelp').textContent='Preview here or open a floating reader';
  $('level').style.width='0px';$('led').style.background='var(--mint)';$('liveScript').replaceChildren();
  controls();setup();transport();textSyntax();
}
function pause(value) {
  if(!live||live.starting)return;
  if(!value&&live.finished){seek(0);live.elapsed=0;}
  live.paused=value;live.prevTime=performance.now();live.mic?.mute(value);
  if(!value)live.follower?.seek(position);
  controls();draw(true);
}
function seek(p) {
  position=clamp(p,0,Math.max(0,parsed.words.length-1));
  if(live){live.finished=false;live.follower?.seek(position);draw(true);}else transport();
}
function tick(){
  if(!live)return;
  const now=performance.now();
  const dt=Math.max(0,Math.min(.5,(now-live.prevTime)/1000));live.prevTime=now;
  if(!live.paused&&!live.starting){
    live.elapsed+=dt;
    if(s().mode==='classic'||(s().mode==='voice'&&live.mic.gate.active(now/1000)))position+=dt*s().wpm/60;
    if(position>=parsed.words.length){position=parsed.words.length;live.finished=true;pause(true);}
  }
  draw();
}
async function start(external) {
  if(!parsed.words.length){toast('Add some spoken words to your script first.');return;}
  if(live)end();
  if(position>=parsed.words.length)position=0;
  const current=live={external,elapsed:0,starting:true,paused:false,prev:-1,
    tokens:renderWords($('liveScript'),parsed)};
  controls();draw(true);
  try{
    if(s().mode!=='classic'){
      current.follower=new SpeechFollower(parsed.words,position);
      current.mic=new ReaderMic(s(),(text,final)=>{
        if(live===current&&!current.paused)position=current.follower.feed(text,final);
      },message=>{if(live===current){end();toast(message);}});
      await current.mic.start();
    }
    if(live!==current)return;
    if(external){
      const failed=await api.start({settings:{...s()},text:page().text,live:liveSnapshot()});
      if(live!==current)return;
      if(failed.length)toast('Some shortcuts are already in use. The reader controls still work.');
    }
    current.starting=false;current.prevTime=performance.now();
    current.interval=setInterval(tick,70);controls();draw(true);
  }catch(err){
    if(live===current){end();
      toast(err.name==='NotAllowedError'?'Microphone access was denied. Try Classic or allow microphone access in system settings.':
        err.name==='NotFoundError'?'No microphone detected. Classic works without one.':err.message);}
  }
}
function launch(){ if(live?.external)end();else void start(true); }
function command(action){
  if(action==='toggle'){if(!live)void start(true);else pause(!live.paused);return;}
  if(action==='stop'){end(true);return;}
  if(action==='faster'||action==='slower'){set('wpm',clamp(s().wpm+(action==='faster'?10:-10),30,480));return;}
  if(action==='mirror'){set('mirror',!s().mirror);draw(true);return;}
  if(action==='home'&&live)live.elapsed=0;
  seek(navigate(action,position,parsed));
}
$('back').onclick=()=>command('previous');$('next').onclick=()=>command('next');
$('rewind').onclick=()=>command('home');$('stop').onclick=()=>command('stop');
$('preview').onclick=()=>live?command('toggle'):void start(false);
$('launch').onclick=launch;$('readCamera').onclick=launch;
$('seek').oninput=()=>seek(Number($('seek').value));
$('liveScript').onclick=e=>{if(e.target.dataset.token!==undefined)seek(Number(e.target.dataset.token));};
api.onClose(()=>end());api.onSeek(seek);api.onCommand(command);
window.addEventListener('keydown',e=>{
  if($('dialog').open)return;
  if(e.key==='Escape'&&live){e.preventDefault();end();return;}
  if(e.ctrlKey||e.metaKey||e.altKey||e.target.closest('input,button,textarea,select'))return;
  if(live&&e.key===' '){e.preventDefault();command('toggle');}
});
tools=mountTools({api,state:()=>state,go,save,write,insert,newPage,insertSnippet,toast,ask,importData,mod,failure});
bindPage();controls();go('studio');
document.body.dataset.ready='yes';

