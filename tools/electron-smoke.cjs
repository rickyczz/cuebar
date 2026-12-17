// SPDX-License-Identifier: GPL-3.0-or-later
// Drives the real Electron main/renderer entry points with an isolated test profile.
const {app,BrowserWindow}=require('electron');
const {writeFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const errors=[];
app.on('web-contents-created',(_,wc)=>{
  wc.on('console-message',details=>{
    const {level,message}=details;
    if(level==='error'||level==='warning')console.log('Renderer:',message.slice(0,500));
    if(level==='error')errors.push(message.slice(0,300));
  });
  wc.on('preload-error',(_e,file,error)=>console.error('Preload error:',file,error.message));
});
require('../desktop/main.cjs');
const evalIn=(window,cmd)=>window.webContents.executeJavaScript(cmd,true);
async function until(check,description,max=7000) {
  const start=Date.now();
  while(Date.now()-start<max) { if(await check())return;await delay(100); }
  throw Error('Timed out waiting for '+description);
}
app.whenReady().then(async()=>{
  const win=BrowserWindow.getAllWindows()[0];
  const run=cmd=>evalIn(win,cmd);
  const click=id=>run('document.getElementById('+JSON.stringify(id)+').click()');
  const tab=key=>run('document.querySelector("[data-tab='+key+']").click()');
  await until(()=>run("document.body?.dataset.ready==='yes'"),'studio');
  console.log('Studio loaded');
  const shot=async(name,window=win)=>{
    await delay(350);
    writeFileSync('artifacts/'+name+'.png',(await window.webContents.capturePage()).toPNG());
  };
  win.setSize(1280,820);await shot('studio');
  assert.match(await run('document.getElementById("wordCount").textContent'),/spoken word/);
  assert.equal(await run('typeof process'),'undefined');
  assert.equal(await run('typeof require'),'undefined');
  await click('preview');await delay(650);
  assert.ok(await run('Number(document.getElementById("seek").value)>0'));
  await click('stop');await click('launch');
  await until(()=>BrowserWindow.getAllWindows().length===2,'reader window');
  const reader=BrowserWindow.getAllWindows().find(w=>w!==win);
  await until(()=>evalIn(reader,'!!document.querySelector(".current")'),'active word');
  await evalIn(reader,'document.getElementById("play").click()');await delay(180);
  assert.equal(await run('document.getElementById("playLabel").textContent'),'Paused');
  await evalIn(reader,'document.querySelector("[data-token=\\"12\\"]").click()');
  await delay(150);assert.equal(await run('Number(document.getElementById("seek").value)'),12);
  console.log('Reader bounds',JSON.stringify(reader.getBounds()));await shot('reader',reader);
  await click('stop');await until(()=>BrowserWindow.getAllWindows().length===1,'reader dismissal');
  console.log('Classic transport, cross-window pause, seek and stop passed');
  await tab('timer');await click('startTimer');await delay(500);
  assert.equal(await run('document.getElementById("startTimer").textContent'),'Pause');
  await shot('timer');await click('resetTimer');
  await tab('notes');await run('const note=document.getElementById("note");note.value="A rehearsal";note.dispatchEvent(new Event("input"));');await click('noteToScript');
  assert.equal(await run('document.getElementById("script").value'),'A rehearsal');
  await tab('snippets');await run('document.querySelector("#snippetList button").click()');
  assert.match(await run('document.getElementById("script").value'),/\[Pause for a beat\]/);
  await tab('links');await run('const u=document.getElementById("dirtyLink");u.value="https://youtu.be/abcd?t=42&si=x";u.dispatchEvent(new Event("input"));');
  assert.equal(await run('document.getElementById("cleanLink").value'),'https://youtu.be/abcd?t=42');
  await tab('monitor');await shot('monitor');
  await tab('studio');await delay(430);
  assert.equal(await run('JSON.parse(localStorage.getItem("cuebar.workspace.v1")).pages.length'),2);
  console.log('Utilities and workspace persistence passed');
  await run('document.querySelector("[data-mode=voice]").click()');await click('preview');
  await until(()=>run('["Voice activated","Waiting for voice"].includes(document.getElementById("playLabel").textContent)'),'local voice gate with synthetic audio',11000);
  await click('stop');console.log('Voice activation with fake microphone passed');
  await tab('camera');await click('openCamera');
  await until(()=>run('document.getElementById("video").srcObject?.active'),'fake camera');
  await click('record');await until(()=>run('!document.getElementById("recordStatus").hidden'),'capture start');
  await delay(1100);await click('record');
  await until(()=>run('!document.getElementById("saveMovie").disabled'),'in-memory camera recording');
  await click('openCamera');await tab('studio');console.log('Synthetic webcam and microphone recording passed');
  await run('document.querySelector("[data-mode=word]").click()');await click('preview');
  await until(()=>run('document.getElementById("playLabel").textContent==="Tracking words"'),'offline English model',51000);
  await delay(500);await click('stop');console.log('Offline word tracking engine initialized');
  assert.deepEqual(errors,[]);
  console.log('Cuebar Electron smoke test passed.');
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});

