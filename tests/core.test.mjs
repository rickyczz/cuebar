// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseScript,navigate,VoiceGate,SpeechFollower,clock,fuzzy,readTextream} from '../desktop/prompt.mjs';
import {SessionTimer,cleanLink,expand,snippetMatch} from '../desktop/utilities.mjs';
import {validate,welcome} from '../desktop/workspace.mjs';

test('prompt preserves layout, markup boundaries and spoken word positions',()=>{
  const t='[Intro goes here]\n\nInside[smile]this is fine. [too';
  const p=parseScript(t);
  assert.equal(p.chunks.map(c=>c.value).join(''),t);
  assert.deepEqual(p.words.map(w=>w.clean),['inside','this','is','fine','too']);
  assert.equal(p.words[1].offset,t.indexOf('this'));
});
test('CJK splitting, cue-only input and RTL detection',()=>{
  assert.equal(parseScript('你好 world').words.length,3);
  assert.equal(parseScript('[Wait] !!!').words.length,0);
  assert.equal(parseScript('[Read] שלום עולם').dir,'rtl');
});
test('sentence jumps and viewport use wrapped lines',()=>{
  const p=parseScript('First part. Second part. Third part.');
  assert.equal(navigate('next',1,p),2);assert.equal(navigate('previous',4,p),2);
  assert.equal(navigate('word-next',5,p),5);
  assert.equal(navigate('down',0,p,[0,0,20,20,40,40],30),4);
  assert.equal(navigate('up',4,p,[0,0,20,20,40,40],20),2);
});
test('voice gating requires two normal frames, or one loud frame; hold is finite',()=>{
  const v=new VoiceGate();
  assert.equal(v.feed(.013,0),false);assert.equal(v.feed(.013,.03),true);
  assert.equal(v.feed(0,.7),true);assert.equal(v.feed(0,.8),false);
  assert.equal(v.feed(.05,1.2),true);v.reset();assert.equal(v.active(1.2),false);
});
test('word tracking ignores cues and repeated partials without double-advancing',()=>{
  const f=new SpeechFollower(parseScript('Hello [look up] world test one two').words);
  assert.equal(f.feed('hello'),1);assert.equal(f.feed('hello'),1);
  assert.equal(f.feed('hello world',true),2);assert.equal(f.feed('test one'),4);
  f.seek(0);assert.equal(f.feed('hello world'),2);assert.equal(f.feed(''),2);
});
test('forward alignment tolerates filler and transcription variants',()=>{
  const f=new SpeechFollower(parseScript('Oh the road is long').words);
  assert.equal(f.feed('oh um the road'),3);
  assert.equal(fuzzy('reading','readin'),true);assert.equal(fuzzy('in','an'),false);
});
test('Textream JSON page round-trip and invalid document handling',()=>{
  const pages=['One\nTwo','[Hello]',''];assert.deepEqual(readTextream(JSON.stringify(pages)),pages);
  for(const bad of ['{}','[]','["One",3]','{bad'])assert.throws(()=>readTextream(bad));
});
test('readout handles a full hour',()=>{assert.equal(clock(3601),'1:00:01');assert.equal(clock(59.2),'01:00');});
test('link cleaner preserves raw encoding, duplicate survivors and anchors',()=>{
  const link='https://EXAMPLE.com/F%C3%A8?%75tm_source=x&x=%74&x=%2f+y&FbClId=3#utm_campaign';
  assert.deepEqual(cleanLink(link),{url:'https://EXAMPLE.com/F%C3%A8?x=%74&x=%2f+y#utm_campaign',removed:['utm_source','FbClId']});
});
test('host-specific link rules respect deep-link timestamps',()=>{
  assert.equal(cleanLink('https://m.youtube.com/?si=b&t=12').url,'https://m.youtube.com/?t=12');
  assert.equal(cleanLink('https://notyoutube.com/?si=b').url,'https://notyoutube.com/?si=b');
  assert.equal(cleanLink('https://x.com/a?t=56#x').url,'https://x.com/a#x');
  assert.equal(cleanLink('https://reddit.com/?%24deep_link=z').url,'https://reddit.com/');
  assert.equal(cleanLink('javascript:alert(1)'),null);
});
test('longest enabled snippet wins and clipboard content is not re-interpreted',()=>{
  const snippets=[{trigger:'hi',enabled:true},{trigger:';hi',enabled:true},{trigger:'hi;hi',enabled:false}];
  assert.equal(snippetMatch('hi;hi',snippets).trigger,';hi');
  assert.equal(expand('{{clipboard}} {{bad}}','{{date}} $&'),'{{date}} $& {{bad}}');
});
test('countdown uses a deadline and preserves remaining time through pause',()=>{
  const timer=new SessionTimer();
  timer.start('timer',1,10);timer.pause(40);
  assert.equal(timer.read(500),30);timer.resume(501);assert.equal(timer.tick(530),false);
  assert.equal(timer.tick(540),true);assert.equal(timer.tick(550),false);assert.equal(timer.read(600),0);
});
test('stopwatch excludes all paused time',()=>{
  const t=new SessionTimer();t.start('stopwatch',0,10);t.pause(15);t.resume(200);
  assert.equal(t.read(210),15);assert.equal(t.tick(999),false);
});
test('Pomodoro cycles require explicit transition and terminate at the target',()=>{
  const t=new SessionTimer();t.start('focus',0,0,{work:1,short:1,total:2});
  assert.equal(t.tick(500),true);assert.equal(t.focuses,1);assert.equal(t.running,false);
  t.next(501);assert.equal(t.phase,'short');t.tick(561);t.next(600);
  assert.equal(t.phase,'focus');t.tick(670);assert.equal(t.canAdvance,false);
});
test('workspace rejects malformed documents; never trusts restored fields',()=>{
  assert.deepEqual(validate(welcome()),welcome());
  const data=welcome();data.settings.mode='bogus';data.settings.font=900;data.unknown='extra';
  assert.deepEqual(validate(data),welcome());data.page=12;assert.throws(()=>validate(data));
});

