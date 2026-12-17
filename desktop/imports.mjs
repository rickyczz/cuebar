// SPDX-License-Identifier: GPL-3.0-or-later
// PowerPoint body-note extraction adapted from Textream (Fatih Kadir Akin, 2026).
// Modified 2026-12-17: in-memory ZIP filtering, relation-aware ordering and page caps.
import {readTextream,MAX_SCRIPT} from './prompt.mjs';
import {unzipSync,strFromU8} from './vendor/unzip.mjs';
const MAX_FILE=32*1024*1024;
const parse=xml=>{
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Unsupported XML declarations.');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw Error('This presentation contains invalid XML.');
  return doc;
};
const elements=(parent,name)=>Array.from(parent.getElementsByTagNameNS('*',name));
function notes(xml){
  const doc=parse(xml);
  return elements(doc,'sp').flatMap(sp=>{
    const type=elements(sp,'ph')[0]?.getAttribute('type');
    if(type && type!=='body')return [];
    return elements(sp,'p').map(p=>elements(p,'t').map(t=>t.textContent).join('').trim()).filter(Boolean);
  }).join('\n').trim();
}
export function pptx(bytes) {
  let size=0,count=0;
  const files=unzipSync(bytes,{filter:f=>{
    if (!/^ppt\/(?:notesSlides\/notesSlide\d+\.xml|slides\/_rels\/slide\d+\.xml\.rels|presentation\.xml|_rels\/presentation\.xml\.rels)$/.test(f.name))return false;
    if ((size+=f.originalSize)>12*1024*1024 || ++count>1500 || f.originalSize>2*1024*1024)throw Error('PowerPoint notes exceed the import limit.');
    return true;
  }});
  const get=name=>files[name] ? strFromU8(files[name]) : '';
  const presentation=get('ppt/presentation.xml'), rels=get('ppt/_rels/presentation.xml.rels');
  const ids=[];
  if(presentation&&rels){
    const names=new Map(elements(parse(rels),'Relationship').map(r=>[
      r.getAttribute('Id'),r.getAttribute('Target')?.match(/slide(\d+)\.xml$/)?.[1]]));
    for(const slide of elements(parse(presentation),'sldId')){
      const n=names.get(slide.getAttribute('r:id'));if(!n)continue;
      const rel=get('ppt/slides/_rels/slide'+n+'.xml.rels');
      if(!rel)continue;
      for(const item of elements(parse(rel),'Relationship')) {
        const no=item.getAttribute('Target')?.match(/notesSlide(\d+)\.xml$/)?.[1];
        if(no)ids.push('ppt/notesSlides/notesSlide'+no+'.xml');
      }
    }
  }
  if(!ids.length)ids.push(...Object.keys(files).filter(k=>k.includes('notesSlide')).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})));
  const pages=ids.filter(k=>files[k]).map(k=>notes(get(k))).filter(t=>t&&!/^\d+$/.test(t));
  if(!pages.length)throw Error('No presenter notes were found in this deck.');
  return pages;
}
export function readFile(name,data){
  if(data.length>MAX_FILE)throw Error('Import files up to 32 MB.');
  if(!/\.(txt|md|textream|pptx)$/i.test(name))throw Error('Choose a .txt, .md, .textream or .pptx file.');
  const pages=/\.pptx$/i.test(name) ? pptx(data) : /\.textream$/i.test(name) ?
    readTextream(strFromU8(data)) : [new TextDecoder().decode(data)];
  if(pages.some(t=>t.length>MAX_SCRIPT) || pages.length>500 ||
     pages.reduce((n,t)=>n+t.length,0)>1500000)throw Error('The document is too long. Try a smaller selection.');
  return pages;
}

