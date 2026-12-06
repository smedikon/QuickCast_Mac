const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quickcast', {
  getBootstrap: () => ipcRenderer.invoke('app:getBootstrap'),
  relaunchApp: () => ipcRenderer.invoke('app:relaunch'),
  getPermissionsStatus: () => ipcRenderer.invoke('permissions:check'),
  requestPermission: (kind) => ipcRenderer.invoke('permissions:request', kind),
  openPermissionSettings: (kind) => ipcRenderer.invoke('permissions:openSettings', kind),
  markFirstRunComplete: () => ipcRenderer.invoke('app:markFirstRunComplete'),
  checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates'),

  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  updateHotkeys: (hotkeys) => ipcRenderer.invoke('settings:updateHotkeys', hotkeys),
  resetHotkeys: () => ipcRenderer.invoke('settings:resetHotkeys'),
  pickSaveFolder: () => ipcRenderer.invoke('settings:pickSaveFolder'),
  saveCustomPreset: (payload) => ipcRenderer.invoke('presets:saveCustom', payload),
  deleteCustomPreset: (id) => ipcRenderer.invoke('presets:deleteCustom', id),

  getDesktopSources: (opts) => ipcRenderer.invoke('capture:getSources', opts),
  getDisplays: () => ipcRenderer.invoke('capture:getDisplays'),
  selectRegion: (displayId) => ipcRenderer.invoke('capture:selectRegion', displayId),
  getWindowInfo: (cgWindowId) => ipcRenderer.invoke('capture:getWindowInfo', cgWindowId),
  checkSystemAudioSupport: () => ipcRenderer.invoke('capture:checkSystemAudioSupport'),

  prepareRecordingUI: (opts) => ipcRenderer.invoke('recording:prepareUI', opts),
  runCountdown: (seconds) => ipcRenderer.invoke('recording:runCountdown', seconds),
  initTempSession: (meta) => ipcRenderer.invoke('recording:initTemp', meta),
  appendTempChunk: (sessionId, uint8Array) => ipcRenderer.invoke('recording:appendChunk', sessionId, uint8Array),
  finalizeTempSession: (payload) => ipcRenderer.invoke('recording:finalize', payload),
  abortTempSession: (sessionId) => ipcRenderer.invoke('recording:abortTemp', sessionId),
  setRecordingState: (state) => ipcRenderer.invoke('recording:setState', state),

  checkRecoverableRecordings: () => ipcRenderer.invoke('recovery:check'),
  recoverRecording: (sessionId) => ipcRenderer.invoke('recovery:recover', sessionId),
  discardRecovery: (sessionId) => ipcRenderer.invoke('recovery:discard', sessionId),

  updateBubbleConfig: (cfg) => ipcRenderer.invoke('bubble:updateConfig', cfg),
  setBubbleStreamActive: (active) => ipcRenderer.invoke('bubble:setActive', active),
  setBubblePreview: (active, cfg) => ipcRenderer.invoke('bubble:setPreview', active, cfg),

  listLibrary: () => ipcRenderer.invoke('library:list'),
  syncLibraryFolder: () => ipcRenderer.invoke('library:syncFolder'),
  pickImportFiles: () => ipcRenderer.invoke('library:pickImportFiles'),
  importFiles: (filePaths) => ipcRenderer.invoke('library:importFiles', filePaths),
  renameRecording: (id, newName, caseId) => ipcRenderer.invoke('library:rename', { id, newName, caseId }),
  deleteRecording: (id) => ipcRenderer.invoke('library:delete', id),
  updateRecordingMetadata: (id, patch) => ipcRenderer.invoke('library:updateMeta', { id, patch }),

  copyVideoFile: (filePath) => ipcRenderer.invoke('share:copyFile', filePath),
  copyFilePath: (filePath) => ipcRenderer.invoke('share:copyPath', filePath),
  revealInFinder: (filePath) => ipcRenderer.invoke('share:revealInFinder', filePath),

  probeVideo: (filePath) => ipcRenderer.invoke('editor:probe', filePath),
  getWaveform: (filePath, buckets) => ipcRenderer.invoke('editor:getWaveform', filePath, buckets),
  detectSilences: (payload) => ipcRenderer.invoke('editor:detectSilences', payload),
  exportEdited: (payload) => ipcRenderer.invoke('editor:export', payload),
  exportGif: (payload) => ipcRenderer.invoke('editor:exportGif', payload),
  cancelExport: () => ipcRenderer.invoke('editor:cancelExport'),

  onInputEvent: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('input:event', handler);
    return () => ipcRenderer.removeListener('input:event', handler);
  },
  onBubbleGeometry: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('bubble:geometry', handler);
    return () => ipcRenderer.removeListener('bubble:geometry', handler);
  },
  onControlCommand: (cb) => {
    const handler = (_, cmd) => cb(cmd);
    ipcRenderer.on('recording:command', handler);
    return () => ipcRenderer.removeListener('recording:command', handler);
  },
  onProgress: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('ffmpeg:progress', handler);
    return () => ipcRenderer.removeListener('ffmpeg:progress', handler);
  },
  onOpenSettings: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('ui:openSettings', handler);
    return () => ipcRenderer.removeListener('ui:openSettings', handler);
  },
  onOpenPermissions: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('ui:openPermissions', handler);
    return () => ipcRenderer.removeListener('ui:openPermissions', handler);
  }
});
