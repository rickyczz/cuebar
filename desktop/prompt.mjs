// SPDX-License-Identifier: GPL-3.0-or-later
// Modified 2026-12-17 for Cuebar. A JavaScript port/adaptation of Textream's
// PromptTextProcessor, PromptNavigation, VoiceActivityDetector, SpeechTextAlignment
// and PromptMatcher. Copyright (c) 2026 Fatih Kadir Akin. See licenses/Textream-MIT.txt.

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const tokenSplit = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\s]+|\s+/gu;
export const MAX_SCRIPT = 250000;

/** Retain whitespace, unclosed bracket text and punctuation; spoken indices only count words. */
export function parseScript(text) {
  const words = [], chunks = [], starts = [];
  const push = (source, offset, cue = false) => {
    for (const match of source.matchAll(tokenSplit)) {
      const value = match[0], clean = cue ? '' : normalize(value);
      const index = clean ? words.length : -1;
      if (clean) {
        words.push({value, clean, offset:offset+match.index});
        starts.push(offset+match.index);
      }
      chunks.push({value, index, cue});
    }
  };
  let cursor = 0, left = null;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '[' && left === null) left = i;
    if (text[i] === ']' && left !== null) {
      push(text.slice(cursor,left),cursor);
      push(text.slice(left,i+1),left,true);
      cursor = i+1;
      left = null;
    }
  }
  push(text.slice(cursor),cursor);
  const sentences = [0];
  let next = 0;
  for (const segment of new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(text)) {
    while (next < starts.length && starts[next] < segment.index) next++;
    if (next < starts.length && next !== sentences.at(-1)) sentences.push(next);
  }
  const lead = words[0]?.clean[0] || '';
  const dir = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(lead) ? 'rtl' : 'ltr';
  return {words,chunks,sentences,dir};
}

export function navigate(action, position, parsed, ys=[], viewport=0) {
  const count = parsed.words.length;
  const current = clamp(Math.floor(position),0,Math.max(0,count-1));
  if (action === 'home' || !count) return 0;
  if (action === 'word-back') return Math.max(0,current-1);
  if (action === 'word-next') return Math.min(count-1,current+1);
  if (action === 'previous') return parsed.sentences.findLast(j => j < current) ?? 0;
  if (action === 'next') return parsed.sentences.find(j => j > current) ?? current;
  if (!Number.isFinite(ys[current]) || viewport <= 0) return current;
  if (action === 'down') {
    const target = ys[current]+viewport;
    const line = ys.find(y => y >= target) ?? ys.at(-1);
    return Math.max(current,ys.findIndex(y => Math.abs(y-line)<0.5));
  }
  if (action === 'up') {
    const target = ys[current]-viewport;
    const line = ys.findLast(y => y <= target);
    return line == null ? 0 : Math.max(0,ys.findIndex(y => Math.abs(y-line)<0.5));
  }
  return current;
}

export class VoiceGate {
  constructor(threshold = 0.012) { this.threshold = threshold; this.reset(); }
  reset() { this.consecutive = 0; this.until = -Infinity; }
  feed(level, now) {
    if (level >= this.threshold * (0.04/0.012)) this.consecutive = 2;
    else if (level >= this.threshold) this.consecutive++;
    else this.consecutive = 0;
    if (this.consecutive >= 2) this.until = Math.max(this.until, now + 0.75);
    return this.active(now);
  }
  active(now) { return now < this.until; }
}

function editDistance(a,b) {
  const row = Array.from({length:b.length+1},(_,i)=>i);
  for (let i=1;i<=a.length;i++) {
    let prior = row[0]; row[0] = i;
    for (let j=1;j<=b.length;j++) {
      const prev = row[j];
      row[j] = a[i-1] === b[j-1] ? prior : 1 + Math.min(prior,row[j-1],prev);
      prior = prev;
    }
  }
  return row[b.length];
}
export function fuzzy(a,b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const n = Math.min(a.length,b.length);
  if (n >= 3 && (a.startsWith(b) || b.startsWith(a))) return true;
  if (n < 3 || a.length > 64 || b.length > 64) return false;
  let same = 0;
  while (same<n && a[same]===b[same]) same++;
  if (same>=Math.max(3,Math.floor(3*n/5))) return true;
  return editDistance(a,b) <= (n<=4 ? 1 : n<=8 ? 2 : Math.floor(Math.max(a.length,b.length)/3));
}

/** Partial hypotheses replace their prior hypothesis. Advance the anchor only on final results. */
export class SpeechFollower {
  constructor(words, start=0) { this.words = words; this.seek(start); }
  seek(start) {
    this.pos = this.base = clamp(Math.floor(start),0,this.words.length);
    this.confirmations = [];
  }
  feed(text, final=false) {
    const spoken = [...text.matchAll(tokenSplit)].map(m=>normalize(m[0])).filter(Boolean);
    const base = this.base, end = Math.min(this.words.length,base+spoken.length+30);
    let i = base, j = 0, hits = 0;
    while (i < end && j < spoken.length) {
      if (fuzzy(this.words[i].clean,spoken[j])) { i++; j++; hits++; continue; }
      // At most five tokens of filler, then at most five omitted script words.
      let skip = 1;
      while(skip<=5 && j+skip<spoken.length && !fuzzy(this.words[i].clean,spoken[j+skip])) skip++;
      if (skip<=5 && j+skip<spoken.length) { j+=skip; continue; }
      skip = 1;
      while(skip<=5 && i+skip<end && !fuzzy(this.words[i+skip].clean,spoken[j])) skip++;
      if(skip<=5 && i+skip<end) { i+=skip; continue; }
      j++;
    }
    if (hits && i > this.pos) {
      this.confirmations.push(i);
      if(this.confirmations.length>3) this.confirmations.shift();
      const confirmed = this.confirmations.filter(p=>Math.abs(p-i)<=1).length>=2;
      const advance = (this.words[i-1].offset+this.words[i-1].value.length)-this.words[this.pos].offset;
      if (advance<=15 || hits>=2 || i===this.pos+1 || confirmed) this.pos=i;
    }
    if (final) { this.base=this.pos; this.confirmations=[]; }
    return this.pos;
  }
}

export function clock(seconds) {
  const n = Math.max(0, Math.ceil(seconds || 0));
  const pad = x => String(x).padStart(2,'0');
  return (n>=3600 ? Math.floor(n/3600)+':' : '')+pad(Math.floor(n/60)%60)+':'+pad(n%60);
}
export function readTextream(data) {
  const pages = JSON.parse(data);
  if (!Array.isArray(pages) || !pages.length || pages.length>500 ||
      pages.some(page => typeof page!=='string' || page.length>MAX_SCRIPT)) {
    throw Error('Expected a Textream file with up to 500 text pages.');
  }
  if(pages.reduce((n,t)=>n+t.length,0)>1500000) throw Error('This script exceeds 1.5 million characters.');
  return pages;
}

