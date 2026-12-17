// SPDX-License-Identifier: GPL-3.0-or-later
import icons from './vendor/icons.mjs';
export const $=id=>document.getElementById(id);
export function icon(key,size=18){
  const node=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const attrs={width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'};
  for(const [name,value] of Object.entries(attrs))node.setAttribute(name,value);
  for(const [tag,data] of icons[key]||[]) {
    const part=document.createElementNS(node.namespaceURI,tag);
    for(const [name,value] of Object.entries(data))part.setAttribute(name,value);
    node.append(part);
  }
  return node;
}
export function decorate(target=document) {
  target.querySelectorAll('[data-i]').forEach(n=>{
    const shape=icon(n.dataset.i,n.dataset.size||17);
    n.replaceWith(shape);
  });
}
export function label(node,key,title='',size=17) {
  node.replaceChildren(icon(key,size));
  if(title)node.append(document.createTextNode(title));
}
export function el(type,cls,text) {
  const n=document.createElement(type); if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;
}
export function button(text,name,action,cls='iconbtn',visible='') {
  const b=el('button',cls);b.title=text;b.setAttribute('aria-label',text);
  if(name)b.append(icon(name));if(visible)b.append(document.createTextNode(visible));
  b.addEventListener('click',action);return b;
}
export function renderWords(node,script) {
  const fragment = document.createDocumentFragment(), refs=[];
  for (const {value,cue,index} of script.chunks) {
    if(index<0 && !cue){fragment.append(document.createTextNode(value));continue;}
    const token=el('span',cue?'direction':'word',value);
    if(index>=0){ refs[index]=token;token.dataset.token=index; }
    fragment.append(token);
  }
  node.dir=script.dir;node.replaceChildren(fragment);return refs;
}
export const styleFor=family=>({sans:'Manrope, system-ui, sans-serif',mono:'ui-monospace, "Cascadia Mono", Menlo, monospace',serif:'Georgia, serif'})[family]||'system-ui';

