const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('hexshift',{
  request:(method,params)=>ipcRenderer.invoke('engine:request',method,params),
  subscribe:listener=>{const handler=(_event,message)=>listener(message);ipcRenderer.on('engine:event',handler);return()=>ipcRenderer.removeListener('engine:event',handler);},
  updateStatus:()=>ipcRenderer.invoke('update:status'),
  checkUpdates:()=>ipcRenderer.invoke('update:check'),
  getAssets:()=>ipcRenderer.invoke('assets:root'),
  pickGamePath:game=>ipcRenderer.invoke('game:pick-path',game),
  installLeaders:()=>ipcRenderer.invoke('eu4:install-leaders'),
  openInternalFolder:()=>ipcRenderer.invoke('folder:internal'),
  windowAction:action=>ipcRenderer.invoke('window:action',action)
});
