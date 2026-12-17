// SPDX-License-Identifier: GPL-3.0-or-later
import { $, decorate, label, renderWords, styleFor } from './ui.mjs';
import { parseScript, navigate, clamp } from './prompt.mjs';
decorate();
const api=window.reader;
const initial=await api.init();
const {text,settings:s} = initial;
document.body.classList.add(s.layout);
$('surface').style.backgroundColor='rgba(6,7,10,'+s.opacity/100+')';
$('surface').style.setProperty('--active',s.color);
$('text').style.fontFamily=styleFor(s.family);
$('text').style.fontSize=s.font+'px';
const parsed=parseScript(text);
const tokens=renderWords($('text'),parsed);
let previous=-1, live, oldPause, lastWheel=0;
function center(){
  if(previous<0 || !tokens[previous])return;
  const current=tokens[previous];
  const y=$('view').clientHeight/2-current.offsetTop-current.offsetHeight/2;
  $('text').style.transform='translateY('+y+'px)';
}
function draw(data){
  if(!data)return;
  live=data;
  const i=clamp(Math.floor(data.pos),0,tokens.length-1);
  if(i!==previous) {
    if(previous>=0) tokens[previous].classList.remove('current');
    for(let j=Math.max(0, Math.min(i,previous));j<=Math.max(i,previous);j++)tokens[j]?.classList.toggle('spoken',j<i);
    tokens[i]?.classList.add('current'); previous=i;center();
  }
  $('view').style.transform='scale('+(data.mirror?-1:1)+','+(s.vertical?-1:1)+')';
  $('state').classList.toggle('paused',data.paused);
  $('clock').textContent=data.elapsed;
  $('countdown').textContent=data.timer;
  $('mode').textContent=data.status;
  $('pace').textContent=s.mode==='word'?'':data.wpm+' wpm';
  if(oldPause!==data.paused){
    label($('play'),data.paused?'Play':'Pause');
    document.body.classList.toggle('stopped',data.paused);
    oldPause=data.paused;
  }
  $('progress').style.width=(Math.min(1,data.pos/Math.max(tokens.length,1))*100)+'%';
}
api.onLive(draw);
draw(initial.live);
new ResizeObserver(center).observe($('view'));document.fonts.ready.then(center);
$('show').onclick=()=>api.show();
$('text').onclick=e=>{const value=e.target.dataset.token;if(value!==undefined)api.seek(Number(value));};
document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>api.command(b.dataset.action));
window.onwheel=e=>{
  const now=performance.now();
  if(!e.deltaY || now-lastWheel<75)return;
  lastWheel=now;api.seek(clamp(previous+(e.deltaY>0?3:-3),0,tokens.length-1));
};
window.onkeydown=e=>{
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='PageUp'||e.key==='PageDown'){
    e.preventDefault(); api.seek(navigate(e.key==='PageUp'?'up':'down',previous,parsed,tokens.map(w=>w.offsetTop),$('view').clientHeight)); return;
  }
  const action=({' ':'toggle',Escape:'stop',Home:'home',ArrowRight:e.shiftKey?'word-next':'next',ArrowLeft:e.shiftKey?'word-back':'previous',ArrowUp:'faster',ArrowDown:'slower',m:'mirror'})[e.key];
  if(action){e.preventDefault();api.command(action);}
};

