// SPDX-License-Identifier: GPL-3.0-or-later
import { MAX_SCRIPT } from './prompt.mjs';
export const colors=['#c9b9ff','#91e8b7','#ffe68c','#ffb184','#ffa3c9','#8bceff','#ffffff'];
export const defaults={mode:'classic',wpm:150,layout:'float',screen:null,font:32,family:'sans',
  color:colors[0],mirror:false,vertical:false,keep:true,shield:false,width:730,height:295,opacity:93,threshold:12};
export function welcome() {
  return {
    schema:1, page:0, currentNote:0,
    pages:[{title:'The opening take',text:'[Look into the lens]\n\nThe best place to start is with a question. What would you try if you knew you could start over?\n\n[Pause for a beat]\n\nMost of us wait until everything is ready. Today, we’re going to try something different. We’ll start small, learn as we go, and make the next take a little better.'}],
    notes:[''], settings:{...defaults},
    snippets:[
      {name:'Pause',trigger:';pause',replacement:'[Pause for a beat]',enabled:true},
      {name:'Next slide',trigger:';slide',replacement:'[Advance to the next slide]',enabled:true},
      {name:'Recording date',trigger:';date',replacement:'Recorded on {{date}}',enabled:true}
    ]
  };
}
function invalid(){throw Error('This is not a valid Cuebar workspace.');}
function str(x,max){if(typeof x!=='string'||x.length>max)invalid();return x;}
function idx(n,length){if(!Number.isInteger(n)||n<0||n>=length)invalid();return n;}
function count(list,max,min=0) { if(!Array.isArray(list)||list.length<min||list.length>max)invalid(); return list; }
export function validate(data){
  if(!data || data.schema!==1)invalid();
  const pages=count(data.pages,500,1).map(p=>({title:str(p.title,80),text:str(p.text,MAX_SCRIPT)}));
  const notes=count(data.notes,100,1).map(n=>str(n,120000));
  const snippets=count(data.snippets,300).map(s=>({
      name:str(s.name,55),trigger:str(s.trigger,40),replacement:str(s.replacement,5000),enabled:s.enabled===true}));
  const settings={...defaults};
  for(const [k,allowed] of Object.entries({mode:['classic','voice','word'],layout:['island','float','full'],
    family:['serif','sans','mono'],color:colors})){
    const v=data.settings?.[k]; if(allowed.includes(v))settings[k]=v;
  }
  for(const [k,[low,high]] of Object.entries({wpm:[30,480],width:[380,1600],height:[165,900],
    font:[16,76],opacity:[35,100],threshold:[4,80],screen:[-2147483648,4294967296]})){
    const v=data.settings?.[k]; if(Number.isInteger(v)&&v>=low&&v<=high)settings[k]=v;
  }
  for(const k of ['keep','mirror','vertical','shield'])if(typeof data.settings?.[k]==='boolean')settings[k]=data.settings[k];
  const result={schema:1,pages,notes,snippets,settings,page:idx(data.page,pages.length),currentNote:idx(data.currentNote,notes.length)};
  if(JSON.stringify(result).length>3500000)throw Error('Workspace exceeds the 3.5 million character limit.');
  return result;
}

