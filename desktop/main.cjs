// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const { app, BrowserWindow, Menu, Tray, screen, nativeImage, globalShortcut,
  powerSaveBlocker, ipcMain, shell, clipboard, dialog, session, protocol, net, Notification } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const root = 'cuebar://studio';
const mac = process.platform === 'darwin';
const file = (...parts)=>path.join(__dirname,...parts);
const icon = file('assets','icon.png');
const headless = !app.isPackaged && process.argv.includes('--cuebar-self-test');
if (headless && process.env.CUEBAR_TEST_DATA) app.setPath('userData',process.env.CUEBAR_TEST_DATA);
protocol.registerSchemesAsPrivileged([{scheme:'cuebar',privileges:{
  standard:true, secure:true, supportFetchAPI:true, stream:true, corsEnabled:true
}}]);
app.setName('Cuebar');
if (process.platform==='win32') app.setAppUserModelId('studio.cuebar.desktop');

let studio, prompt, tray, blocker, manualAwake=false, promptAwake=false, promptInit;
let active=false, paused=false, nextId=0;
const shelf=new Map();
const fileLimit=32*1024*1024;
const send=(window,channel,...args)=>{if (window && !window.isDestroyed()) window.webContents.send(channel,...args);};
const commands = new Set(['home','previous','next','word-back','word-next','up','down','toggle','stop','faster','slower','mirror','focus','restart']);
function command(action) { if(commands.has(action))send(studio,'command',action); }
function reportAwake() {
  const wanted = manualAwake || promptAwake;
  if (wanted && blocker===undefined) blocker=powerSaveBlocker.start('prevent-display-sleep');
  if (!wanted && blocker!==undefined) { powerSaveBlocker.stop(blocker); blocker=undefined; }
  const state={manual:manualAwake, on:blocker!==undefined && powerSaveBlocker.isStarted(blocker)};
  send(studio,'awake',state); return state;
}
function showStudio(section) {
  if (!studio || studio.isDestroyed()) return;
  if(studio.isMinimized())studio.restore();
  studio.show(); studio.focus();
  if(section)send(studio,'navigate',section);
}
function updateTray() {
  if (!tray) return;
  const items=[
    {label:'Open Cuebar',click:()=>showStudio('studio')},
    {label:active ? (paused?'Resume reading':'Pause reading'):'Start teleprompter',click:()=>command('toggle')},
    {label:'End reading',enabled:active,click:()=>command('stop')},
    {type:'separator'},
    ...[['Timer','timer'],['Scratchpad','notes'],['Shelf','shelf'],['System monitor','monitor']].map(([label,key])=>({label,click:()=>showStudio(key)})),
    {type:'separator'},
    {label:'Keep display awake',type:'checkbox',checked:manualAwake,click: item=>{manualAwake=item.checked;reportAwake();}},
    {label:'Quit Cuebar',role:'quit'}
  ];
  tray.setContextMenu(Menu.buildFromTemplate(items));
}
function sourceURL(url) {
  try {const u=new URL(url);return u.protocol==='cuebar:' && u.host==='studio' && !u.username && !u.password;}
  catch {return false;}
}
function wireProtocol() {
  protocol.handle('cuebar', req=>{
    const pathname = new URL(req.url).pathname;
    if (!sourceURL(req.url) || !/^\/(?:[a-z-]+\.(?:html|css|mjs)|assets\/[a-zA-Z0-9@.-]+\.(?:png|svg)|vendor\/(?:manrope\.woff2|icons\.mjs|unzip\.mjs|speech(?:-worker)?\.js|english-0\.15\.tar\.gz))$/.test(pathname))
      return new Response('Not found',{status:404});
    return net.fetch(pathToFileURL(file(pathname.slice(1))).href);
  });
  const ses=session.defaultSession;
  const permitted=(wc, permission, origin)=>wc && wc===studio?.webContents && sourceURL(origin) &&
    (permission==='media' || permission==='notifications' || permission==='fullscreen');
  ses.setPermissionCheckHandler((wc,p,origin)=>permitted(wc,p,origin));
  ses.setPermissionRequestHandler((wc,p,cb,details)=>cb(Boolean(permitted(wc,p,details.requestingUrl||wc?.getURL()))));
  ses.setDevicePermissionHandler(()=>false);
  ses.on('will-download',e=>e.preventDefault());
}
function windowBase(extra) {
  const w = new BrowserWindow({icon,show:false,...extra,
    webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,
      preload:file('preload.cjs'),backgroundThrottling:false,spellcheck:false}});
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  w.webContents.on('will-navigate', e=>e.preventDefault());
  w.webContents.on('will-attach-webview', e=>e.preventDefault());
  w.webContents.on('render-process-gone',()=>{if(!w.isDestroyed())w.destroy();});
  w.webContents.on('did-fail-load',(_e,code,reason,url)=>console.error('Load error',code,reason,new URL(url).pathname));
  return w;
}
function makeStudio(){
  const box=screen.getPrimaryDisplay().workArea;
  studio=windowBase({width:Math.min(1280,box.width),height:Math.min(820,box.height),
    minWidth:880,minHeight:595,title:'Cuebar',backgroundColor:'#131418',autoHideMenuBar:true});
  studio.on('closed',()=>{studio=null;app.quit();});
  studio.once('ready-to-show',()=>studio.show());
  studio.loadURL(root+'/index.html');
  if(!headless) {
    try {
      const image = nativeImage.createFromPath(mac?file('assets','trayTemplate.png'):icon);
      tray=new Tray(mac?image:image.resize({width:20,height:20}));
      tray.setToolTip('Cuebar • Presentation studio');
      if (!mac)tray.on('click',()=>showStudio());
      updateTray();
    } catch { console.warn('Tray unavailable; controls are still in the studio.'); }
  }
}
const displays=()=>screen.getAllDisplays().map((d,i)=>({id:d.id,name:d.label||'Display '+(i+1),primary:d.id===screen.getPrimaryDisplay().id}));
const shortcuts={'CommandOrControl+Alt+Space':'toggle','CommandOrControl+Alt+Left':'previous',
  'CommandOrControl+Alt+Right':'next','CommandOrControl+Alt+Escape':'stop'};
function setPromptWindow(settings) {
  const d = screen.getAllDisplays().find(d=>d.id===settings.screen) || screen.getPrimaryDisplay();
  const isFull=settings.layout==='full', docked=settings.layout==='island';
  const region=headless&&d.workArea.width<380 ? {width:1280,height:820,x:0,y:0} : isFull ? d.bounds : d.workArea;
  const width=isFull?region.width:Math.min(region.width,Math.max(380,Math.min(1600,Number(settings.width)||720)));
  const height=isFull?region.height:Math.min(region.height,Math.max(165,Math.min(900,Number(settings.height)||275)));
  const x=region.x+Math.round((region.width-width)/2);
  const y=region.y+(isFull||docked?0:Math.round((region.height-height)*0.29));
  prompt=windowBase({x,y,width,height,minWidth:Math.min(360,width),minHeight:Math.min(160,height),title:'Cuebar reader',
    frame:false,hasShadow:false,backgroundColor:'#00000000',transparent:true,alwaysOnTop:true,
    skipTaskbar:true,fullscreenable:false,resizable:!isFull&&!docked,movable:!docked&&!isFull});
  prompt.setMenu(null);
  prompt.setAlwaysOnTop(true,'screen-saver');
  if(mac)prompt.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
  if(settings.shield) prompt.setContentProtection(true);
  const w=prompt;
  w.once('ready-to-show',()=>{if(!w.isDestroyed() && w===prompt) w.show();});
  w.on('closed',()=>{ if(w!==prompt)return; endPrompt(); send(studio,'reader-closed'); });
  w.loadURL(root+'/reader.html');
}
function endPrompt() {
  const w=prompt;prompt=null;
  if (w && !w.isDestroyed())w.destroy();
  active=false;paused=false;promptInit=null;promptAwake=false;
  globalShortcut.unregisterAll(); reportAwake();updateTray();
}
function beginPrompt(data) {
  if(!data || typeof data.text!=='string' || data.text.length>250000 || !data.settings)throw Error('Invalid page');
  if(prompt)endPrompt();
  active=true;promptInit={...data,session:++nextId};promptAwake=!!data.settings.keep;
  reportAwake();updateTray();
  try{setPromptWindow(data.settings);}catch(e){endPrompt();throw e;}
  const failed=[];
  if(!headless)for(const [combo,action] of Object.entries(shortcuts)) {
    try{ if(!globalShortcut.register(combo,()=>command(action)))failed.push(combo); }catch{failed.push(combo);}
  }
  return failed;
}
function cpu() {
  const acc={idle:0,total:0};
  for(const {times} of os.cpus()) {
    acc.idle+=times.idle;
    acc.total+=Object.values(times).reduce((a,b)=>a+b,0);
  } return acc;
}
let lastCpu=cpu();
async function metrics() {
  const current=cpu(), total=current.total-lastCpu.total;
  const percent=total ? Math.min(100,Math.max(0,Math.round(100-100*(current.idle-lastCpu.idle)/total))) : null;
  lastCpu=current;
  const disk=await fs.statfs(os.homedir()).catch(()=>null);
  return {cpu:percent,cores:os.cpus().length,used:os.totalmem()-os.freemem(),memory:os.totalmem(),
    uptime:os.uptime(),free:disk?disk.bavail*disk.bsize:null,size:disk?disk.blocks*disk.bsize:null};
}
function verify(e,window) {
  if(!window || window.isDestroyed() || e.sender!==window.webContents ||
     e.senderFrame!==window.webContents.mainFrame || !sourceURL(e.senderFrame.url)) throw Error('Invalid request origin');
}
function handlers() {
  function handle(name,fn,w=()=>studio){ipcMain.handle(name,(e,...args)=>{verify(e,w());return fn(...args);});}
  handle('system',()=>({mac,version:app.getVersion(),screens:displays(),awake:reportAwake()}));
  handle('metrics',metrics);
  handle('set-awake',value=>{manualAwake=value===true;updateTray();return reportAwake();});
  handle('start',beginPrompt);
  handle('stop',()=>{endPrompt(); if(studio?.isMinimized())studio.restore();});
  handle('reader-init',()=>promptInit,()=>prompt);
  handle('reader-command',key=>command(key),()=>prompt);
  handle('reader-seek',index=>{ if(Number.isInteger(index)&&index>=0&&index<=250000)send(studio,'seek',index); },()=>prompt);
  handle('reader-update',data=>{
    if (!prompt || !promptInit) return;
    if (paused!==data.paused) {paused=data.paused;updateTray();}
    promptInit.live=data; send(prompt,'live',data);
  });
  handle('show-studio',()=>showStudio(),()=>prompt);
  handle('read-clipboard',()=>clipboard.readText().slice(0,250000));
  handle('write-clipboard',t=>{if(typeof t==='string'&&t.length<=250000)clipboard.writeText(t);});
  handle('notify',text=>{
    if (typeof text==='string' && Notification.isSupported() && !headless)
      new Notification({title:'Cuebar',body:text.slice(0,90),icon}).show();
  });
  handle('licenses',()=>shell.openPath(file('NOTICE')));
  handle('pick-files',async()=>{
    const choice=await dialog.showOpenDialog(studio,{title:'Add files to your shelf',properties:['openFile','multiSelections']});
    if(choice.canceled)return [];
    const entries=[];
    for(const p of choice.filePaths.slice(0,Math.max(0,32-shelf.size))){
      const stat=await fs.stat(p).catch(()=>null);if(!stat?.isFile())continue;
      const id=randomUUID();shelf.set(id,p);
      entries.push({id,label:path.basename(p),size:stat.size});
    }
    return entries;
  });
  handle('shelf',async(id,action)=>{
    const p=shelf.get(id);if(!p)throw Error('File not found.');
    if(action==='reveal'){shell.showItemInFolder(p);return;}
    if(action==='remove'){shelf.delete(id);return;}
    if(action==='import'&&/\.(md|txt|textream|pptx)$/i.test(p)) {
      const info=await fs.stat(p);
      if(info.size>fileLimit)throw Error('File too large.');
      return {name:path.basename(p),data:Uint8Array.from(await fs.readFile(p))};
    }
    throw Error('Select a text, markdown, Textream or PowerPoint file.');
  });
  handle('export',async(kind,data)=>{
    const names={txt:'Script.txt',note:'Note.md',textream:'Script.textream',movie:'Rehearsal.webm',workspace:'Cuebar-backup.json'};
    if(!Object.hasOwn(names,kind))throw Error('Invalid export.');
    if(kind==='movie'? !(data instanceof Uint8Array)||data.length>220*1024*1024:
      typeof data!=='string'||data.length>6000000)throw Error('Export too large.');
    const name=names[kind],ext=path.extname(name).slice(1);
    const result=await dialog.showSaveDialog(studio,{defaultPath:name,filters:[{name:'Cuebar export',extensions:[ext]}]});
    if(result.canceled||!result.filePath)return false;
    if(path.extname(result.filePath).toLowerCase()!=='.'+ext)throw Error('Use the requested file extension: .'+ext);
    await fs.writeFile(result.filePath,data);
    return true;
  });
}
app.on('before-quit',()=>{globalShortcut.unregisterAll(); if(prompt&&!prompt.isDestroyed())prompt.destroy();});
app.on('window-all-closed',()=>app.quit());
app.on('activate',()=>showStudio());
app.whenReady().then(()=>{
  wireProtocol();handlers();makeStudio();
  for(const event of ['display-added','display-removed','display-metrics-changed'])
    screen.on(event,()=>send(studio,'screens',displays()));
  const template=[
    ...(mac?[{role:'appMenu'}]:[]),
    {label:'File',submenu:[
      {label:'Open script…',accelerator:'CommandOrControl+O',click:()=>{showStudio('studio');send(studio,'navigate','open');}},
      {label:'Export script…',accelerator:'CommandOrControl+S',click:()=>send(studio,'navigate','save')},
      {type:'separator'},{role:mac?'close':'quit'}]},
    {role:'editMenu'},
    {label:'Studio',submenu:[{label:'Quick actions',accelerator:'CommandOrControl+K',click:()=>{showStudio();send(studio,'navigate','commands');}},
      {label:'Start or pause reading',accelerator:'CommandOrControl+Enter',click:()=>command('toggle')},
      {label:'End reading',click:()=>command('stop')}]},
    {role:'windowMenu'}
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
});

