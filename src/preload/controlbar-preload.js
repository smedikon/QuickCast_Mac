const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('controlBarApi', {
  onState: (cb) => {
    const handler = (_, state) => cb(state);
    ipcRenderer.on('controlbar:state', handler);
    return () => ipcRenderer.removeListener('controlbar:state', handler);
  },
  sendAction: (action) => ipcRenderer.send('controlbar:action', action),
  dragDelta: (dx, dy) => ipcRenderer.send('controlbar:dragDelta', { dx, dy })
});
