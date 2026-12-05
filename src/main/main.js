const {
  app,
  BrowserWindow,
  ipcMain,
  desktopCapturer,
  systemPreferences,
  screen,
  shell,
  dialog,
  clipboard,
  globalShortcut,
  Menu,
  Tray,
  nativeImage,
  session
} = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');

const { LocalStore } = require('./store');
const nativeHelper = require('./native-helper');
const ffmpegService = require('./ffmpeg-service');

// Enable native macOS system audio loopback capture on macOS 14.2+ / ScreenCaptureKit
if (process.platform === 'darwin') {
  app.commandLine.appendSwitch(
    'enable-features',
    'MacLoopbackAudioForScreenShare,MacSckSystemAudioLoopbackOverride'
  );
}

let store = null;
let mainWindow = null;
let bubbleWindow = null;
let controlBarWindow = null;
let countdownWindow = null;
let tray = null;

let isQuitting = false;
let inputMonitor = null;
let screenGrantedAtLaunch = null;

// Temp crash-safe recording file descriptors
const activeTempSessions = new Map();

// Shared state for recording & floating windows
let recordingState = {
  status: 'idle', // 'idle' | 'countdown' | 'recording' | 'paused' | 'finalizing'
  elapsedSec: 0,
  micMuted: false,
  cameraVisible: true,
  cameraEnabled: false
};

let pendingDisplaySourceId = null;

const BUBBLE_SIZES = {
  S: 128,
  M: 176,
  L: 232
};

function getThumbCacheDir() {
  const dir = path.join(app.getPath('userData'), 'thumbnails');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getTrayIconPath(isRecording) {
  const name = isRecording ? 'trayRec.png' : 'trayTemplate.png';
  const prodPath = path.join(process.resourcesPath || '', 'app.asar', 'build', name);
  const devPath = path.resolve(__dirname, '..', '..', 'build', name);
  return fs.existsSync(devPath) ? devPath : prodPath;
}

function updateTrayMenu() {
  if (!tray) return;
  const iconPath = getTrayIconPath(recordingState.status === 'recording' || recordingState.status === 'paused');
  if (fs.existsSync(iconPath)) {
    const img = nativeImage.createFromPath(iconPath);
    if (recordingState.status !== 'recording' && recordingState.status !== 'paused') {
      img.setTemplateImage(true);
    }
    tray.setImage(img);
  }
  const active = recordingState.status === 'recording' || recordingState.status === 'paused';
  const contextMenu = Menu.buildFromTemplate([
    {
      label: active ? 'Stop Recording' : 'Start Recording',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('recording:command', { action: 'toggle-record' });
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Open QuickCast',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: 'Quit QuickCast',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
}

function syncTrayEnabled(enabled) {
  if (enabled && !tray) {
    const iconPath = getTrayIconPath(false);
    const img = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
    img.setTemplateImage(true);
    tray = new Tray(img);
    tray.setToolTip('QuickCast');
    updateTrayMenu();
  } else if (!enabled && tray) {
    tray.destroy();
    tray = null;
  }
}

function buildAppMenu() {
  const template = [
    {
      label: 'QuickCast',
      submenu: [
        { role: 'about', label: 'About QuickCast' },
        { type: 'separator' },
        {
          label: 'Settings…',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.show();
              mainWindow.webContents.send('ui:openSettings');
            }
          }
        },
        {
          label: 'Permissions Status…',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.show();
              mainWindow.webContents.send('ui:openPermissions');
            }
          }
        },
        { type: 'separator' },
        { role: 'hide', label: 'Hide QuickCast' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        {
          label: 'Quit QuickCast',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            isQuitting = true;
            app.quit();
          }
        }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'Recording',
      submenu: [
        {
          label: 'Start / Stop Recording (⌘⇧R)',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('recording:command', { action: 'toggle-record' });
            }
          }
        },
        {
          label: 'Pause / Resume Recording (⌘⇧P)',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('recording:command', { action: 'toggle-pause' });
            }
          }
        },
        {
          label: 'Add Chapter Marker (⌘⇧M)',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('recording:command', { action: 'add-marker' });
            }
          }
        }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 960,
    minHeight: 680,
    title: 'QuickCast',
    backgroundColor: '#0F1115',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'main-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  mainWindow.webContents.setBackgroundThrottling(false);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('close', (e) => {
    if (!isQuitting && store && store.getSettings().menuBarIcon) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function getBubblePxSize(sizeKey) {
  return BUBBLE_SIZES[sizeKey] || BUBBLE_SIZES.M;
}

function getBubbleDefaultBounds(sizeKey, corner, displayObj) {
  const targetDisplay = displayObj || screen.getPrimaryDisplay();
  const wa = targetDisplay.workArea;
  const px = getBubblePxSize(sizeKey);
  const winSize = px + 24;
  const margin = 24;

  let x = wa.x + wa.width - winSize - margin;
  let y = wa.y + wa.height - winSize - margin;
  if (corner === 'bottom-left') {
    x = wa.x + margin;
    y = wa.y + wa.height - winSize - margin;
  } else if (corner === 'top-left') {
    x = wa.x + margin;
    y = wa.y + margin;
  } else if (corner === 'top-right') {
    x = wa.x + wa.width - winSize - margin;
    y = wa.y + margin;
  }
  return { x: Math.round(x), y: Math.round(y), width: winSize, height: winSize };
}

function broadcastBubbleGeometry() {
  if (!mainWindow || mainWindow.isDestroyed() || !store) return;
  const s = store.getSettings();
  const bounds =
    bubbleWindow && !bubbleWindow.isDestroyed()
      ? bubbleWindow.getBounds()
      : getBubbleDefaultBounds(s.bubbleSize, s.bubbleCorner);

  const disp = screen.getDisplayMatching(bounds);
  mainWindow.webContents.send('bubble:geometry', {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    pxSize: getBubblePxSize(s.bubbleSize),
    size: s.bubbleSize,
    mirrored: s.bubbleMirrored,
    visible: s.bubbleVisible,
    displayBounds: disp.bounds
  });
}

function createOrShowBubbleWindow({ deviceId = '', active = true } = {}) {
  const s = store.getSettings();
  const bounds = s.bubblePosition
    ? {
        x: s.bubblePosition.x,
        y: s.bubblePosition.y,
        width: getBubblePxSize(s.bubbleSize) + 24,
        height: getBubblePxSize(s.bubbleSize) + 24
      }
    : getBubbleDefaultBounds(s.bubbleSize, s.bubbleCorner);

  if (!bubbleWindow || bubbleWindow.isDestroyed()) {
    bubbleWindow = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'bubble-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });
    // Exclude from desktopCapturer & window capture so the bubble window never shows as a stray artifact
    bubbleWindow.setContentProtection(true);
    bubbleWindow.setAlwaysOnTop(true, 'screen-saver');
    bubbleWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    bubbleWindow.loadFile(path.join(__dirname, '..', 'renderer', 'bubble.html'));
    bubbleWindow.once('ready-to-show', () => {
      if (bubbleWindow && !bubbleWindow.isDestroyed()) {
        bubbleWindow.webContents.send('bubble:config', {
          deviceId,
          size: s.bubbleSize,
          pxSize: getBubblePxSize(s.bubbleSize),
          mirrored: s.bubbleMirrored,
          visible: s.bubbleVisible,
          active
        });
        if (s.bubbleVisible && active) {
          bubbleWindow.showInactive();
        }
        broadcastBubbleGeometry();
      }
    });
  } else {
    bubbleWindow.setBounds(bounds);
    bubbleWindow.webContents.send('bubble:config', {
      deviceId,
      size: s.bubbleSize,
      pxSize: getBubblePxSize(s.bubbleSize),
      mirrored: s.bubbleMirrored,
      visible: s.bubbleVisible,
      active
    });
    if (s.bubbleVisible && active) {
      bubbleWindow.showInactive();
    } else {
      bubbleWindow.hide();
    }
    broadcastBubbleGeometry();
  }
}

function hideBubbleWindow() {
  if (bubbleWindow && !bubbleWindow.isDestroyed()) {
    bubbleWindow.webContents.send('bubble:config', { active: false, visible: false });
    bubbleWindow.hide();
  }
}

function createOrShowControlBar() {
  const disp = screen.getPrimaryDisplay();
  const wa = disp.workArea;
  const width = 536;
  const height = 54;
  const x = Math.round(wa.x + (wa.width - width) / 2);
  const y = Math.round(wa.y + wa.height - height - 22);

  if (!controlBarWindow || controlBarWindow.isDestroyed()) {
    controlBarWindow = new BrowserWindow({
      x,
      y,
      width,
      height,
      frame: false,
      transparent: true,
      hasShadow: true,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'controlbar-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });
    controlBarWindow.setContentProtection(true);
    controlBarWindow.setAlwaysOnTop(true, 'screen-saver');
    controlBarWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    controlBarWindow.loadFile(path.join(__dirname, '..', 'renderer', 'controlbar.html'));
    controlBarWindow.once('ready-to-show', () => {
      if (controlBarWindow && !controlBarWindow.isDestroyed()) {
        controlBarWindow.webContents.send('controlbar:state', recordingState);
        controlBarWindow.showInactive();
      }
    });
  } else {
    controlBarWindow.webContents.send('controlbar:state', recordingState);
    controlBarWindow.showInactive();
  }
}

function hideControlBar() {
  if (controlBarWindow && !controlBarWindow.isDestroyed()) {
    controlBarWindow.hide();
  }
}

function showCountdownWindow(seconds = 3) {
  return new Promise((resolve) => {
    const disp = screen.getPrimaryDisplay();
    const wa = disp.workArea;
    const size = 220;
    const x = Math.round(wa.x + (wa.width - size) / 2);
    const y = Math.round(wa.y + (wa.height - size) / 2);

    if (!countdownWindow || countdownWindow.isDestroyed()) {
      countdownWindow = new BrowserWindow({
        x,
        y,
        width: size,
        height: size,
        frame: false,
        transparent: true,
        hasShadow: false,
        resizable: false,
        focusable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        backgroundColor: '#00000000',
        webPreferences: {
          preload: path.join(__dirname, '..', 'preload', 'countdown-preload.js'),
          contextIsolation: true,
          nodeIntegration: false
        }
      });
      countdownWindow.setContentProtection(true);
      countdownWindow.setAlwaysOnTop(true, 'screen-saver');
      countdownWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      countdownWindow.loadFile(path.join(__dirname, '..', 'renderer', 'countdown.html'));
    }

    const startTicks = () => {
      let current = seconds;
      countdownWindow.showInactive();
      countdownWindow.webContents.send('countdown:tick', current);
      const timer = setInterval(() => {
        current -= 1;
        if (current <= 0) {
          clearInterval(timer);
          if (countdownWindow && !countdownWindow.isDestroyed()) {
            countdownWindow.hide();
          }
          resolve();
        } else if (countdownWindow && !countdownWindow.isDestroyed()) {
          countdownWindow.webContents.send('countdown:tick', current);
        }
      }, 1000);
    };

    if (countdownWindow.webContents.isLoading()) {
      countdownWindow.webContents.once('did-finish-load', startTicks);
    } else {
      startTicks();
    }
  });
}

function registerGlobalHotkeys() {
  globalShortcut.unregisterAll();
  globalShortcut.register('CommandOrControl+Shift+R', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording:command', { action: 'toggle-record' });
    }
  });
  globalShortcut.register('CommandOrControl+Shift+P', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording:command', { action: 'toggle-pause' });
    }
  });
  globalShortcut.register('CommandOrControl+Shift+M', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording:command', { action: 'add-marker' });
    }
  });
}

async function checkAllPermissions() {
  const micStatus =
    process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('microphone') : 'granted';
  const camStatus =
    process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('camera') : 'granted';
  let screenStatus =
    process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('screen') : 'granted';

  // Run native CGPreflightScreenCaptureAccess + test capture to detect "needs relaunch"
  let preflightOk = await nativeHelper.checkScreenPermissionPreflight();
  let testCaptureOk = false;
  try {
    const srcs = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 64, height: 36 }
    });
    testCaptureOk = Array.isArray(srcs) && srcs.length > 0 && srcs.some((s) => !s.thumbnail.isEmpty());
  } catch {
    testCaptureOk = false;
  }

  // On macOS, if Screen Recording was granted while QuickCast was running,
  // preflight/systemPreferences may report granted while live capture remains blocked until relaunch.
  if (screenGrantedAtLaunch === null) {
    screenGrantedAtLaunch = screenStatus === 'granted' || preflightOk === true || testCaptureOk;
  }

  const systemReportsGranted = screenStatus === 'granted' || preflightOk === true;
  const screenNeedsRelaunch =
    process.platform === 'darwin' &&
    ((!screenGrantedAtLaunch && systemReportsGranted) || (systemReportsGranted && !testCaptureOk));

  const screenEffectiveGranted = testCaptureOk || (systemReportsGranted && !screenNeedsRelaunch);
  if (screenEffectiveGranted) {
    screenStatus = 'granted';
  }

  return {
    screen: {
      status: screenStatus,
      granted: screenEffectiveGranted,
      needsRelaunch: screenNeedsRelaunch,
      preflightOk,
      testCaptureOk
    },
    camera: {
      status: camStatus,
      granted: camStatus === 'granted'
    },
    microphone: {
      status: micStatus,
      granted: micStatus === 'granted'
    }
  };
}

function setupIPC() {
  ipcMain.handle('app:getBootstrap', async () => {
    const permissions = await checkAllPermissions();
    const settings = store.getSettings();
    const presets = store.getAllPresets();
    const library = store.listLibrary();
    return {
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      osRelease: os.release(),
      permissions,
      settings,
      presets,
      library
    };
  });

  ipcMain.handle('app:relaunch', () => {
    isQuitting = true;
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('app:markFirstRunComplete', () => {
    return store.updateSettings({ firstRunCompleted: true });
  });

  ipcMain.handle('permissions:check', () => checkAllPermissions());

  ipcMain.handle('permissions:request', async (_, kind) => {
    if (process.platform !== 'darwin') {
      return checkAllPermissions();
    }
    if (kind === 'camera') {
      await systemPreferences.askForMediaAccess('camera');
    } else if (kind === 'microphone') {
      await systemPreferences.askForMediaAccess('microphone');
    } else if (kind === 'screen') {
      await nativeHelper.requestScreenPermissionPreflight();
      try {
        await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 16, height: 16 } });
      } catch {
        // triggers macOS TCC prompt
      }
    }
    return checkAllPermissions();
  });

  ipcMain.handle('permissions:openSettings', async (_, kind) => {
    const urls = {
      screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
      camera: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
      microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
      accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
    };
    await shell.openExternal(urls[kind] || urls.screen);
    return true;
  });

  ipcMain.handle('settings:update', (_, patch) => {
    const updated = store.updateSettings(patch);
    if (Object.prototype.hasOwnProperty.call(patch, 'menuBarIcon')) {
      syncTrayEnabled(Boolean(updated.menuBarIcon));
    }
    return updated;
  });

  ipcMain.handle('settings:pickSaveFolder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose QuickCast Save Folder',
      defaultPath: store.getSettings().saveFolder,
      properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || !res.filePaths[0]) {
      return null;
    }
    const updated = store.updateSettings({ saveFolder: res.filePaths[0] });
    return updated.saveFolder;
  });

  ipcMain.handle('presets:saveCustom', (_, payload) => {
    store.saveCustomPreset(payload);
    return store.getAllPresets();
  });

  ipcMain.handle('presets:deleteCustom', (_, id) => {
    return store.deleteCustomPreset(id);
  });

  ipcMain.handle('capture:getSources', async (_, opts = {}) => {
    const types = opts.types || ['screen', 'window'];
    const sources = await desktopCapturer.getSources({
      types,
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true
    });
    return sources
      .filter((s) => {
        // Never list QuickCast's own overlay bubble or control bar in window picker
        if (s.id.startsWith('window:')) {
          const lower = (s.name || '').toLowerCase();
          if (lower === 'quickcast camera' || lower === 'quickcast controls' || lower === 'quickcast countdown') {
            return false;
          }
        }
        return true;
      })
      .map((s) => ({
        id: s.id,
        name: s.name,
        display_id: s.display_id,
        thumbnailDataUrl: s.thumbnail ? s.thumbnail.toDataURL() : '',
        appIconDataUrl: s.appIcon ? s.appIcon.toDataURL() : ''
      }));
  });

  ipcMain.handle('capture:getDisplays', () => {
    const primaryId = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, idx) => ({
      id: String(d.id),
      isPrimary: d.id === primaryId,
      label: d.label || `Display ${idx + 1}`,
      bounds: d.bounds,
      scaleFactor: d.scaleFactor
    }));
  });

  ipcMain.handle('capture:getWindowInfo', (_, cgWindowId) => {
    return nativeHelper.getWindowInfo(cgWindowId);
  });

  ipcMain.handle('capture:checkSystemAudioSupport', () => {
    // macOS 13+ supports ScreenCaptureKit; Electron loopback audio works natively on macOS 14.2+ (Darwin 23.2+)
    // and falls back gracefully to BlackHole on older versions or when unavailable.
    const darwinMajor = parseInt(os.release().split('.')[0], 10) || 22;
    return {
      platform: process.platform,
      darwinMajor,
      nativeLoopbackSupported: darwinMajor >= 23
    };
  });

  ipcMain.handle('recording:prepareUI', (_, opts = {}) => {
    pendingDisplaySourceId = opts.sourceId || null;
    recordingState = {
      status: opts.status || 'recording',
      elapsedSec: 0,
      micMuted: Boolean(opts.micMuted),
      cameraEnabled: Boolean(opts.cameraEnabled),
      cameraVisible: opts.cameraVisible !== false && Boolean(opts.cameraEnabled)
    };
    createOrShowControlBar();
    if (opts.cameraEnabled) {
      createOrShowBubbleWindow({ deviceId: opts.cameraDeviceId || '', active: true });
    } else {
      hideBubbleWindow();
    }
    if (opts.enableInputMonitor) {
      if (inputMonitor) inputMonitor.stop();
      inputMonitor = nativeHelper.startInputMonitor((ev) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('input:event', ev);
        }
      });
    }
    updateTrayMenu();
    return true;
  });

  ipcMain.handle('recording:runCountdown', async (_, seconds = 3) => {
    await showCountdownWindow(seconds);
    return true;
  });

  ipcMain.handle('recording:setState', (_, patch) => {
    recordingState = { ...recordingState, ...patch };
    if (controlBarWindow && !controlBarWindow.isDestroyed()) {
      controlBarWindow.webContents.send('controlbar:state', recordingState);
    }
    if (recordingState.status === 'idle' || recordingState.status === 'finalizing') {
      hideControlBar();
      hideBubbleWindow();
      if (inputMonitor) {
        inputMonitor.stop();
        inputMonitor = null;
      }
    }
    updateTrayMenu();
    return recordingState;
  });

  ipcMain.handle('recording:initTemp', async (_, meta) => {
    const tempDir = store.getTempDir();
    const sessionId = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const webmPath = path.join(tempDir, `${sessionId}.webm`);
    const metaPath = path.join(tempDir, `${sessionId}.json`);
    const fh = await fs.promises.open(webmPath, 'w');
    const sessionMeta = {
      sessionId,
      webmPath,
      metaPath,
      createdAt: new Date().toISOString(),
      ...meta
    };
    await fs.promises.writeFile(metaPath, JSON.stringify(sessionMeta, null, 2), 'utf8');
    activeTempSessions.set(sessionId, {
      fh,
      webmPath,
      metaPath,
      meta: sessionMeta,
      writeQueue: Promise.resolve()
    });
    return { sessionId, webmPath };
  });

  ipcMain.handle('recording:appendChunk', (_, sessionId, chunkData) => {
    const sess = activeTempSessions.get(sessionId);
    if (!sess) return false;
    const buf = Buffer.isBuffer(chunkData) ? chunkData : Buffer.from(chunkData);
    // Serialize async disk writes + datasync so 1s crash-safe flushes never block the Electron main thread
    sess.writeQueue = sess.writeQueue.then(async () => {
      await sess.fh.write(buf, 0, buf.length, null);
      await sess.fh.datasync();
    });
    return sess.writeQueue.then(() => true);
  });

  ipcMain.handle('recording:finalize', async (_, payload) => {
    const { sessionId, caseId, sourceName, sourceTitle, quality, chapters, durationHintSec } = payload;
    const sess = activeTempSessions.get(sessionId);
    if (!sess) {
      throw new Error('Recording temp session not found.');
    }
    try {
      await sess.writeQueue;
      await sess.fh.datasync();
    } catch {
      // ignore
    }
    try {
      await sess.fh.close();
    } catch {
      // ignore
    }
    activeTempSessions.delete(sessionId);

    const saveFolder = store.getSettings().saveFolder;
    const baseName = store.buildOutputBaseName(caseId, new Date());
    const mp4Path = store.uniqueFilePath(saveFolder, baseName, '.mp4');

    const probe = await ffmpegService.finalizeRecording({
      webmPath: sess.webmPath,
      mp4Path,
      chapters: chapters || [],
      quality: quality || '1080p',
      onProgress: (pct) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ffmpeg:progress', { task: 'finalize', pct });
        }
      }
    });

    const id = `qc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const thumbPath = path.join(getThumbCacheDir(), `${id}.jpg`);
    await ffmpegService.generateThumbnail(mp4Path, thumbPath).catch(() => null);

    const stat = fs.statSync(mp4Path);
    const cleanCaseId = store.sanitizeCaseId(caseId);
    const entry = {
      id,
      filePath: mp4Path,
      fileName: path.basename(mp4Path),
      caseId: cleanCaseId,
      createdAt: new Date().toISOString(),
      durationSec: probe.durationSec || durationHintSec || 0,
      sizeBytes: stat.size,
      width: probe.width,
      height: probe.height,
      sourceName: sourceName || 'Display',
      sourceTitle: sourceTitle || sourceName || 'Display',
      chapters: chapters || [],
      thumbnailPath: fs.existsSync(thumbPath) ? thumbPath : ''
    };

    if (cleanCaseId) {
      store.writeSidecarTxt(mp4Path, {
        caseId: cleanCaseId,
        recordedAtIso: entry.createdAt,
        durationSec: entry.durationSec,
        sourceTitle: entry.sourceTitle,
        width: entry.width,
        height: entry.height,
        chapters: entry.chapters
      });
    }

    store.upsertRecording(entry);

    // Clean up temp files after MP4 is safely written
    try {
      if (fs.existsSync(sess.webmPath)) fs.unlinkSync(sess.webmPath);
      if (fs.existsSync(sess.metaPath)) fs.unlinkSync(sess.metaPath);
    } catch {
      // ignore
    }

    return entry;
  });

  ipcMain.handle('recording:abortTemp', async (_, sessionId) => {
    const sess = activeTempSessions.get(sessionId);
    if (!sess) return false;
    try {
      await sess.writeQueue;
      await sess.fh.close();
    } catch {
      // ignore
    }
    activeTempSessions.delete(sessionId);
    try {
      if (fs.existsSync(sess.webmPath)) fs.unlinkSync(sess.webmPath);
      if (fs.existsSync(sess.metaPath)) fs.unlinkSync(sess.metaPath);
    } catch {
      // ignore
    }
    return true;
  });

  ipcMain.handle('recovery:check', () => {
    const tempDir = store.getTempDir();
    if (!fs.existsSync(tempDir)) return [];
    const files = fs.readdirSync(tempDir);
    const recoverable = [];
    for (const f of files) {
      if (!f.endsWith('.webm')) continue;
      const webmPath = path.join(tempDir, f);
      const sessionId = f.replace(/\.webm$/, '');
      if (activeTempSessions.has(sessionId)) continue;
      const st = fs.statSync(webmPath);
      if (st.size < 4096) continue;
      const metaPath = path.join(tempDir, `${sessionId}.json`);
      let meta = {};
      if (fs.existsSync(metaPath)) {
        try {
          meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        } catch {
          // ignore
        }
      }
      recoverable.push({
        sessionId,
        webmPath,
        metaPath,
        sizeBytes: st.size,
        createdAt: meta.createdAt || st.mtime.toISOString(),
        caseId: meta.caseId || '',
        sourceTitle: meta.sourceTitle || meta.sourceName || 'Screen Recording',
        quality: meta.quality || '1080p'
      });
    }
    return recoverable;
  });

  ipcMain.handle('recovery:recover', async (_, sessionId) => {
    const tempDir = store.getTempDir();
    const webmPath = path.join(tempDir, `${sessionId}.webm`);
    const metaPath = path.join(tempDir, `${sessionId}.json`);
    if (!fs.existsSync(webmPath)) {
      throw new Error('Recoverable temp file no longer exists.');
    }
    let meta = {};
    if (fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      } catch {
        // ignore
      }
    }

    const saveFolder = store.getSettings().saveFolder;
    const baseName = `${store.buildOutputBaseName(meta.caseId, new Date())} - recovered`;
    const mp4Path = store.uniqueFilePath(saveFolder, baseName, '.mp4');

    const probe = await ffmpegService.finalizeRecording({
      webmPath,
      mp4Path,
      chapters: meta.chapters || [],
      quality: meta.quality || '1080p',
      onProgress: (pct) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ffmpeg:progress', { task: 'recover', pct });
        }
      }
    });

    const id = `qc-rec-${Date.now()}`;
    const thumbPath = path.join(getThumbCacheDir(), `${id}.jpg`);
    await ffmpegService.generateThumbnail(mp4Path, thumbPath).catch(() => null);
    const stat = fs.statSync(mp4Path);
    const cleanCaseId = store.sanitizeCaseId(meta.caseId);

    const entry = {
      id,
      filePath: mp4Path,
      fileName: path.basename(mp4Path),
      caseId: cleanCaseId,
      createdAt: meta.createdAt || new Date().toISOString(),
      durationSec: probe.durationSec,
      sizeBytes: stat.size,
      width: probe.width,
      height: probe.height,
      sourceName: meta.sourceName || 'Recovered Recording',
      sourceTitle: meta.sourceTitle || 'Recovered Recording',
      chapters: meta.chapters || [],
      thumbnailPath: fs.existsSync(thumbPath) ? thumbPath : ''
    };
    if (cleanCaseId) {
      store.writeSidecarTxt(mp4Path, {
        caseId: cleanCaseId,
        recordedAtIso: entry.createdAt,
        durationSec: entry.durationSec,
        sourceTitle: entry.sourceTitle,
        width: entry.width,
        height: entry.height,
        chapters: entry.chapters
      });
    }
    store.upsertRecording(entry);

    try {
      if (fs.existsSync(webmPath)) fs.unlinkSync(webmPath);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    } catch {
      // ignore
    }
    return entry;
  });

  ipcMain.handle('recovery:discard', (_, sessionId) => {
    const tempDir = store.getTempDir();
    const webmPath = path.join(tempDir, `${sessionId}.webm`);
    const metaPath = path.join(tempDir, `${sessionId}.json`);
    if (fs.existsSync(webmPath)) fs.unlinkSync(webmPath);
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    return true;
  });

  // Bubble controls
  ipcMain.handle('bubble:updateConfig', (_, cfg) => {
    const patch = {};
    if (cfg.size) patch.bubbleSize = cfg.size;
    if (cfg.corner) {
      patch.bubbleCorner = cfg.corner;
      patch.bubblePosition = null;
    }
    if (typeof cfg.mirrored === 'boolean') patch.bubbleMirrored = cfg.mirrored;
    if (typeof cfg.visible === 'boolean') patch.bubbleVisible = cfg.visible;
    const updated = store.updateSettings(patch);
    if (cfg.previewActive) {
      createOrShowBubbleWindow({ deviceId: cfg.deviceId || '', active: true });
    } else if (bubbleWindow && !bubbleWindow.isDestroyed() && bubbleWindow.isVisible()) {
      createOrShowBubbleWindow({ deviceId: cfg.deviceId || '', active: true });
    }
    broadcastBubbleGeometry();
    return updated;
  });

  ipcMain.handle('bubble:setActive', (_, active) => {
    if (active) {
      const s = store.getSettings();
      createOrShowBubbleWindow({ deviceId: s.lastUsed.cameraDeviceId || '', active: true });
    } else {
      hideBubbleWindow();
    }
    return true;
  });

  ipcMain.on('bubble:dragDelta', (_, { dx, dy }) => {
    if (!bubbleWindow || bubbleWindow.isDestroyed()) return;
    const b = bubbleWindow.getBounds();
    bubbleWindow.setPosition(Math.round(b.x + dx), Math.round(b.y + dy));
    broadcastBubbleGeometry();
  });

  ipcMain.on('bubble:dragEnd', () => {
    if (!bubbleWindow || bubbleWindow.isDestroyed()) return;
    const b = bubbleWindow.getBounds();
    store.updateSettings({ bubblePosition: { x: b.x, y: b.y } });
    broadcastBubbleGeometry();
  });

  ipcMain.on('bubble:setSize', (_, size) => {
    const updated = store.updateSettings({ bubbleSize: size });
    if (bubbleWindow && !bubbleWindow.isDestroyed()) {
      const b = bubbleWindow.getBounds();
      const winSize = getBubblePxSize(updated.bubbleSize) + 24;
      bubbleWindow.setBounds({ x: b.x, y: b.y, width: winSize, height: winSize });
      bubbleWindow.webContents.send('bubble:config', {
        size: updated.bubbleSize,
        pxSize: getBubblePxSize(updated.bubbleSize),
        mirrored: updated.bubbleMirrored,
        visible: updated.bubbleVisible,
        active: true
      });
      broadcastBubbleGeometry();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('bubble:geometry', { size: updated.bubbleSize });
    }
  });

  ipcMain.on('bubble:toggleMirror', () => {
    const s = store.getSettings();
    const updated = store.updateSettings({ bubbleMirrored: !s.bubbleMirrored });
    if (bubbleWindow && !bubbleWindow.isDestroyed()) {
      bubbleWindow.webContents.send('bubble:config', {
        size: updated.bubbleSize,
        pxSize: getBubblePxSize(updated.bubbleSize),
        mirrored: updated.bubbleMirrored,
        visible: updated.bubbleVisible,
        active: true
      });
    }
    broadcastBubbleGeometry();
  });

  ipcMain.on('bubble:hide', () => {
    store.updateSettings({ bubbleVisible: false });
    recordingState.cameraVisible = false;
    hideBubbleWindow();
    if (controlBarWindow && !controlBarWindow.isDestroyed()) {
      controlBarWindow.webContents.send('controlbar:state', recordingState);
    }
    broadcastBubbleGeometry();
  });

  ipcMain.on('controlbar:dragDelta', (_, { dx, dy }) => {
    if (!controlBarWindow || controlBarWindow.isDestroyed()) return;
    const b = controlBarWindow.getBounds();
    controlBarWindow.setPosition(Math.round(b.x + dx), Math.round(b.y + dy));
  });

  ipcMain.on('controlbar:action', (_, action) => {
    if (action === 'toggle-camera') {
      const s = store.getSettings();
      const nextVis = !s.bubbleVisible;
      store.updateSettings({ bubbleVisible: nextVis });
      recordingState.cameraVisible = nextVis;
      if (nextVis && recordingState.cameraEnabled) {
        createOrShowBubbleWindow({ deviceId: s.lastUsed.cameraDeviceId || '', active: true });
      } else {
        hideBubbleWindow();
      }
      if (controlBarWindow && !controlBarWindow.isDestroyed()) {
        controlBarWindow.webContents.send('controlbar:state', recordingState);
      }
      broadcastBubbleGeometry();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording:command', { action });
    }
  });

  // Library & sharing
  ipcMain.handle('library:list', () => store.listLibrary());

  ipcMain.handle('library:rename', (_, { id, newName, caseId }) => {
    return store.renameRecording(id, newName, caseId);
  });

  ipcMain.handle('library:delete', (_, id) => {
    return store.deleteRecording(id);
  });

  ipcMain.handle('library:updateMeta', (_, { id, patch }) => {
    const updated = store.updateRecording(id, patch);
    if (updated && (updated.caseId || fs.existsSync(updated.filePath.replace(/\.mp4$/i, '.txt')))) {
      store.writeSidecarTxt(updated.filePath, {
        caseId: updated.caseId,
        recordedAtIso: updated.createdAt,
        durationSec: updated.durationSec,
        sourceTitle: updated.sourceTitle || updated.sourceName,
        width: updated.width,
        height: updated.height,
        chapters: updated.chapters || []
      });
    }
    return updated;
  });

  ipcMain.handle('share:copyFile', async (_, filePath) => {
    return nativeHelper.copyFileToClipboard(filePath);
  });

  ipcMain.handle('share:copyPath', (_, filePath) => {
    clipboard.writeText(filePath);
    return true;
  });

  ipcMain.handle('share:revealInFinder', (_, filePath) => {
    shell.showItemInFolder(filePath);
    return true;
  });

  // Editor ffmpeg operations
  ipcMain.handle('editor:probe', (_, filePath) => ffmpegService.probeMedia(filePath));

  ipcMain.handle('editor:detectSilences', (_, payload) => ffmpegService.detectSilences(payload));

  ipcMain.handle('editor:export', async (_, payload) => {
    const { recordingId, inputPath, trimStart, trimEnd, cuts, blurs, chapters, preset } = payload;
    const dir = path.dirname(inputPath);
    const origBase = path.basename(inputPath, path.extname(inputPath));
    const suffix = preset === 'email' ? ' - edited (email)' : ' - edited';
    const outputPath = store.uniqueFilePath(dir, `${origBase}${suffix}`, '.mp4');

    const result = await ffmpegService.exportEditedVideo({
      inputPath,
      outputPath,
      trimStart,
      trimEnd,
      cuts,
      blurs,
      chapters,
      preset,
      onProgress: (pct) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ffmpeg:progress', { task: 'export', pct });
        }
      }
    });

    const orig = recordingId ? store.getRecordingById(recordingId) : null;
    const probe = await ffmpegService.probeMedia(outputPath);
    const newId = `qc-edit-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const thumbPath = path.join(getThumbCacheDir(), `${newId}.jpg`);
    await ffmpegService.generateThumbnail(outputPath, thumbPath).catch(() => null);

    const entry = {
      id: newId,
      filePath: outputPath,
      fileName: path.basename(outputPath),
      caseId: orig ? orig.caseId : '',
      createdAt: new Date().toISOString(),
      durationSec: probe.durationSec,
      sizeBytes: result.sizeBytes,
      width: probe.width,
      height: probe.height,
      sourceName: orig ? orig.sourceName : 'Edited Clip',
      sourceTitle: orig ? orig.sourceTitle : 'Edited Clip',
      chapters: probe.chapters || [],
      thumbnailPath: fs.existsSync(thumbPath) ? thumbPath : ''
    };

    if (entry.caseId) {
      store.writeSidecarTxt(outputPath, {
        caseId: entry.caseId,
        recordedAtIso: entry.createdAt,
        durationSec: entry.durationSec,
        sourceTitle: entry.sourceTitle,
        width: entry.width,
        height: entry.height,
        chapters: entry.chapters
      });
    }
    store.upsertRecording(entry);

    return {
      entry,
      warning: result.warning || null,
      usedStreamCopy: result.usedStreamCopy
    };
  });

  ipcMain.handle('editor:exportGif', async (_, payload) => {
    const { inputPath, trimStart, trimEnd, cuts, blurs } = payload;
    const dir = path.dirname(inputPath);
    const origBase = path.basename(inputPath, path.extname(inputPath));
    const outputPath = store.uniqueFilePath(dir, `${origBase} - clip`, '.gif');

    const res = await ffmpegService.exportGif({
      inputPath,
      outputPath,
      trimStart,
      trimEnd,
      cuts,
      blurs,
      onProgress: (pct) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ffmpeg:progress', { task: 'gif', pct });
        }
      }
    });
    return res;
  });
}

app.whenReady().then(async () => {
  app.setName('QuickCast');
  store = new LocalStore(app.getPath('userData'));

  // Handle getDisplayMedia() for macOS native system loopback audio capture
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      const chosen =
        sources.find((s) => s.id === pendingDisplaySourceId) ||
        sources.find((s) => s.id.startsWith('screen:')) ||
        sources[0];
      if (!chosen) {
        callback({});
        return;
      }
      callback({
        video: chosen,
        audio: request.audioRequested ? 'loopback' : undefined
      });
    } catch {
      callback({});
    }
  });

  buildAppMenu();
  setupIPC();
  createMainWindow();
  registerGlobalHotkeys();

  if (store.getSettings().menuBarIcon) {
    syncTrayEnabled(true);
  }

  // Automated smoke test hook for CI / local verification
  if (process.env.ELECTRON_SMOKE_TEST === '1') {
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const perms = await checkAllPermissions();
        const displays = screen.getAllDisplays().length;
        console.log(
          JSON.stringify({
            smokeTest: 'ok',
            appName: app.getName(),
            displays,
            permissions: {
              screen: perms.screen.status,
              camera: perms.camera.status,
              microphone: perms.microphone.status
            }
          })
        );
        setTimeout(() => {
          isQuitting = true;
          app.quit();
        }, 500);
      } catch (err) {
        console.error('SMOKE_TEST_FAIL:', err);
        process.exit(1);
      }
    });
  }

  // Env-gated visual screenshot capture for design verification & docs (dev-only script)
  if (process.env.QUICKCAST_SCREENSHOT_DIR) {
    const captureScript = path.resolve(__dirname, '..', '..', 'scripts', 'capture-screenshots.js');
    if (fs.existsSync(captureScript)) {
      const { runScreenshotCapture } = require(captureScript);
      runScreenshotCapture({
        app,
        mainWindow,
        createOrShowControlBar,
        hideControlBar,
        getControlBarWindow: () => controlBarWindow,
        setRecordingState: (next) => {
          recordingState = { ...recordingState, ...next };
        },
        ffmpegService,
        markQuitting: () => {
          isQuitting = true;
        }
      });
    }
  }
});

app.on('activate', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
  } else if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  if (inputMonitor) {
    inputMonitor.stop();
    inputMonitor = null;
  }
  for (const [, sess] of activeTempSessions.entries()) {
    if (sess.fh) {
      sess.fh.close().catch(() => {});
    }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || !store || !store.getSettings().menuBarIcon) {
    app.quit();
  }
});
