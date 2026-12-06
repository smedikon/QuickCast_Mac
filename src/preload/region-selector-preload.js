const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('regionSelectorApi', {
  onInit: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('region:init', handler);
    return () => ipcRenderer.removeListener('region:init', handler);
  },
  confirm: (rect) => ipcRenderer.send('region:confirm', rect),
  cancel: () => ipcRenderer.send('region:cancel')
});
