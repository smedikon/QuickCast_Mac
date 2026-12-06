const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('annotatorApi', {
  onState: (cb) => {
    const handler = (_, state) => cb(state);
    ipcRenderer.on('annotator:state', handler);
    return () => ipcRenderer.removeListener('annotator:state', handler);
  },
  onCommand: (cb) => {
    const handler = (_, cmd) => cb(cmd);
    ipcRenderer.on('annotator:command', handler);
    return () => ipcRenderer.removeListener('annotator:command', handler);
  },
  exitDraw: () => ipcRenderer.send('annotator:exitDraw')
});
