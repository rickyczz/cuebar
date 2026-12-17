// SPDX-License-Identifier: GPL-3.0-or-later
// No raw ipcRenderer, filesystem paths, Node objects or remote URLs cross this bridge.
const {contextBridge,ipcRenderer}=require('electron');
const invoke=key=>(...args)=>ipcRenderer.invoke(key,...args);
const on=key=>cb=>{const listener=(_event,data)=>cb(data);ipcRenderer.on(key,listener);
  return ()=>ipcRenderer.removeListener(key,listener);};
if(location.pathname==='/reader.html'){
  contextBridge.exposeInMainWorld('reader',{init:invoke('reader-init'),command:invoke('reader-command'),
    seek:invoke('reader-seek'),show:invoke('show-studio'),onLive:on('live')});
}else{
  contextBridge.exposeInMainWorld('cuebar',{
    system:invoke('system'),metrics:invoke('metrics'),awake:invoke('set-awake'),
    start:invoke('start'),stop:invoke('stop'),update:invoke('reader-update'),
    readClipboard:invoke('read-clipboard'),copy:invoke('write-clipboard'),
    notify:invoke('notify'),licenses:invoke('licenses'),pickFiles:invoke('pick-files'),
    shelf:invoke('shelf'),saveFile:invoke('export'),onCommand:on('command'),onSeek:on('seek'),
    onClose:on('reader-closed'),onAwake:on('awake'),onScreens:on('screens'),onNavigate:on('navigate')
  });
}

