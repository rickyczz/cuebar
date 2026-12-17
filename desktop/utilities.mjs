// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Vorssaint
// Modified 2026-12-17: Cuebar JavaScript port of URLCleaning.swift,
// NotchTimerSupport.swift and TextSnippetSupport.swift, with desktop-editor integration.
import { clamp } from './prompt.mjs';
import { globalRules, hostRules } from './query-rules.mjs';

export function cleanLink(input) {
  const url = input.trim();
  if (/\s/.test(url) || !/^https?:\/\//i.test(url)) return null;
  let host;
  try { host=new URL(url).hostname.toLowerCase(); } catch { return null; }
  if (!host) return null;
  const hash = url.indexOf('#'), end = hash < 0 ? url.length : hash;
  const q = url.indexOf('?'), removed = new Set();
  if (q<0 || q>=end) return {url,removed:[]};
  const rules = new Set(globalRules);
  for (const [site,params] of Object.entries(hostRules))
    if (host===site || host.endsWith('.'+site)) params.forEach(k=>rules.add(k));
  // Keep original encoding and ordering including repeated parameters and fragments.
  const kept=url.slice(q+1,end).split('&').filter(pair=>{
    let key=pair.split('=',1)[0];
    try {key=decodeURIComponent(key);} catch {}
    const k=key.toLowerCase();
    if (k.startsWith('utm_') || rules.has(k)) {removed.add(key);return false;}
    return true;
  });
  return {url:url.slice(0,q)+(kept.length ? '?'+kept.join('&') : '')+url.slice(end),removed:[...removed]};
}

export function snippetMatch(before,snippets) {
  const last = before.slice(-64);
  return snippets.reduce((best,s)=>{
    if (!s.enabled || !s.trigger || s.trigger.length>40 || /\s/.test(s.trigger) ||
        (best && s.trigger.length<=best.trigger.length)) return best;
    return (s.ignoresCase ? last.toLowerCase().endsWith(s.trigger.toLowerCase()) : last.endsWith(s.trigger)) ? s : best;
  },null);
}

export function expand(value,clipboard='',date=new Date(),locale=undefined) {
  const day = date.toLocaleDateString(locale,{dateStyle:'medium'});
  const time = date.toLocaleTimeString(locale,{timeStyle:'short'});
  return value.replaceAll('{{date}}',day).replaceAll('{{time}}',time)
    .replaceAll('{{datetime}}',day+' '+time).replaceAll('{{clipboard}}',()=>clipboard);
}

export class SessionTimer {
  constructor() { this.reset(); }
  reset() { this.mode='timer'; this.phase='timer'; this.duration=300;
    this.anchor=null; this.paused=null; this.complete=false; this.focuses=0; }
  get running(){ return this.anchor !== null; }
  get active(){return this.running || this.paused!==null || this.complete;}
  get canAdvance(){return this.mode==='focus' && this.complete && this.focuses<this.total;}
  read(now) {
    if (this.running) return Math.max(0,this.mode==='stopwatch' ? now-this.anchor : this.anchor-now);
    return this.paused ?? (this.complete ? 0 : this.duration);
  }
  start(mode,mins,now,config={}) {
    if(this.active || !Number.isFinite(now)) return;
    this.mode=this.phase=mode; this.focuses=0;
    this.work=clamp(config.work??25,1,180);
    this.short=clamp(config.short??5,1,60);
    this.long=clamp(config.long??15,1,60);
    this.every=clamp(config.every??4,1,24);
    this.total=clamp(config.total??4,1,24);
    this.duration=mode==='stopwatch'?0:60*(mode==='focus'?this.work:clamp(mins,1,180));
    this.anchor=now+this.duration;
  }
  tick(now) {
    if (!this.running || this.mode==='stopwatch' || now<this.anchor || !Number.isFinite(now)) return false;
    this.anchor=null; this.paused=null; this.complete=true;
    if(this.phase==='focus')this.focuses++;
    return true;
  }
  pause(now) {
    if (!this.running || this.tick(now)) return;
    this.paused=this.read(now); this.anchor=null;
  }
  resume(now){
    if (this.paused===null) return;
    this.anchor=now+(this.mode==='stopwatch'?-this.paused:this.paused);
    this.paused=null;
  }
  next(now) {
    if (!this.canAdvance) return;
    this.phase=this.phase==='focus' ? (this.focuses%this.every===0?'long':'short') : 'focus';
    this.duration=60*(this.phase==='focus'?this.work:this.phase==='short'?this.short:this.long);
    this.anchor=now+this.duration; this.complete=false;
  }
}

