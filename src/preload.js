'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  loadData: (opts) => ipcRenderer.invoke('tasks:load', opts || {}),
  wikiGuide: (url) => ipcRenderer.invoke('wiki:guide', url),
  openExternal: (url) => ipcRenderer.send('open:external', url),
  set: (patch) => ipcRenderer.send('overlay:set', patch),
  setHotkeys: (hk) => ipcRenderer.invoke('hotkeys:set', hk),
  resetHotkeys: () => ipcRenderer.invoke('hotkeys:reset'),
  suspendHotkeys: (on) => ipcRenderer.send('hotkeys:suspend', !!on),
  minimize: () => ipcRenderer.send('window:minimize'),
  close: () => ipcRenderer.send('window:close'),
  onState: (cb) => ipcRenderer.on('overlay:state', (_e, s) => cb(s)),
  onPrice: (cb) => ipcRenderer.on('price:result', (_e, r) => cb(r)),
  readProgress: () => ipcRenderer.sendSync('progress:read'),
  saveProgress: (p) => ipcRenderer.send('progress:save', p),
  onUpdate: (cb) => ipcRenderer.on('update:state', (_e, s) => cb(s)),
  checkUpdate: () => ipcRenderer.send('update:check'),
  installUpdate: () => ipcRenderer.send('update:install'),
  openReleases: () => ipcRenderer.send('update:page'),
  openDataFolder: () => ipcRenderer.send('profile:open')
});
