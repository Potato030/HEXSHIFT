const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('hexshift', {
  modePresets: {
    list: (game) => ipcRenderer.invoke('modes:list', game),
    open: (game, name) => ipcRenderer.invoke('modes:open', game, name),
    importFile: (game) => ipcRenderer.invoke('modes:import', game),
    save: (preset, source) => ipcRenderer.invoke('modes:save', preset, source),
    folder: (game) => ipcRenderer.invoke('modes:folder', game),
  },
  request: (method, params) => ipcRenderer.invoke('engine:request', method, params),
  subscribe: (listener) => {
    const handler = (_event, message) => listener(message);
    ipcRenderer.on('engine:event', handler);
    return () => ipcRenderer.removeListener('engine:event', handler);
  },
  updateStatus: () => ipcRenderer.invoke('update:status'),
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  respondToUpdate: (id, accept) => ipcRenderer.invoke('update:respond', id, accept),
  getOptions: () => ipcRenderer.invoke('preferences:get'),
  libraryInfo: () => ipcRenderer.invoke('game:library'),
  playExtra: (id) => ipcRenderer.invoke('game:play-extra', id),
  extraStatus: (id) => ipcRenderer.invoke('game:extra-status', id),
  play: (game, source, auto) => ipcRenderer.invoke('game:play', game, source, auto),
  cancelPlay: () => ipcRenderer.invoke('game:cancel-play'),
  playStatus: () => ipcRenderer.invoke('game:play-status'),
  openStore: (game, store) => ipcRenderer.invoke('game:store', game, store),
  setOptions: (delta) => ipcRenderer.invoke('preferences:patch', delta),
  previewNotice: () => ipcRenderer.invoke('preferences:preview'),
  ...(process.argv.filter((arg) => arg.startsWith('--hexshift-recording=')).at(-1) ===
  '--hexshift-recording=on'
    ? {
        video: {
          write: (chunk) => ipcRenderer.invoke('video:write', chunk),
          finish: () => ipcRenderer.invoke('video:finish'),
        },
      }
    : {}),
  dropGamePath: (game, file) => ipcRenderer.invoke('game:drop-path', game, webUtils.getPathForFile(file)),
  getAssets: () => ipcRenderer.invoke('assets:root'),
  pickGamePath: (game) => ipcRenderer.invoke('game:pick-path', game),
  runGameTool: (game, tool) => ipcRenderer.invoke('game:tool', game, tool),
  windowAction: (action) => ipcRenderer.invoke('window:action', action),
});
