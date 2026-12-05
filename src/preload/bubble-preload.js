const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bubbleApi', {
  onConfig: (cb) => {
    const handler = (_, cfg) => cb(cfg);
    ipcRenderer.on('bubble:config', handler);
    return () => ipcRenderer.removeListener('bubble:config', handler);
  },
  sendDragDelta: (dx, dy) => ipcRenderer.send('bubble:dragDelta', { dx, dy }),
  endDrag: () => ipcRenderer.send('bubble:dragEnd'),
  setSize: (size) => ipcRenderer.send('bubble:setSize', size),
  toggleMirror: () => ipcRenderer.send('bubble:toggleMirror'),
  hideBubble: () => ipcRenderer.send('bubble:hide')
});
