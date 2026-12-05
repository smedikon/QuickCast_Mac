const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('countdownApi', {
  onTick: (cb) => {
    const handler = (_, num) => cb(num);
    ipcRenderer.on('countdown:tick', handler);
    return () => ipcRenderer.removeListener('countdown:tick', handler);
  }
});
