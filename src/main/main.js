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

const { LocalStore, DEFAULT_HOTKEYS } = require('./store');
const nativeHelper = require('./native-helper');
const ffmpegService = require('./ffmpeg-service');
const {
  PERMISSION_SETTINGS_URLS,
  RecordingLifecycleGuard,
  TempSessionManager,
  listRecoverableSessions,
  resolveTargetDisplay,
  CONTROL_BAR_WIDTH_COLLAPSED,
  CONTROL_BAR_WIDTH_EXPANDED,
  computeControlBarBounds,
  computeCountdownBounds,
  computeAnnotatorBounds,
  registerHotkeysWithRegistry,
  syncLibraryFolder,
  importMp4Files,
  checkForUpdates,
  buildPermissionsReport
} = require('./backend-helpers');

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
let regionSelectorWindow = null;
let annotatorWindow = null;
let tray = null;

let isQuitting = false;
let inputMonitor = null;
let screenGrantedAtLaunch = null;

// Temp crash-safe recording file descriptors & lifecycle guards
const tempSessionManager = new TempSessionManager();
const lifecycleGuard = new RecordingLifecycleGuard();
let countdownPromise = null;
let activeExportController = null;
let activeTargetDisplay = null;

// Shared state for recording & floating windows
let annotatorState = {
  drawing: false,
  tool: 'pen', // 'pen' | 'arrow' | 'box'
  laserFade: false
};

let recordingState = {
  status: 'idle', // 'idle' | 'countdown' | 'recording' | 'paused' | 'finalizing'
  elapsedSec: 0,
  micMuted: false,
  cameraVisible: true,
  cameraEnabled: false,
  annotatorDrawing: false,
  annotatorTool: 'pen',
  annotatorLaserFade: false
};

let pendingDisplaySourceId = null;

function sendRecordingCommand(action) {
  if (action === 'toggle-record' && !lifecycleGuard.canToggleRecord()) {
    return false;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('recording:command', { action });
    return true;
  }
  return false;
}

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
        sendRecordingCommand('toggle-record');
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
            sendRecordingCommand('toggle-record');
          }
        },
        {
          label: 'Pause / Resume Recording (⌘⇧P)',
          click: () => {
            sendRecordingCommand('toggle-pause');
          }
        },
        {
          label: 'Add Chapter Marker (⌘⇧M)',
          click: () => {
            sendRecordingCommand('add-marker');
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

function createOrShowBubbleWindow({ deviceId = '', active = true, displayObj = null } = {}) {
  const s = store.getSettings();
  const bounds = s.bubblePosition
    ? {
        x: s.bubblePosition.x,
        y: s.bubblePosition.y,
        width: getBubblePxSize(s.bubbleSize) + 24,
        height: getBubblePxSize(s.bubbleSize) + 24
      }
    : getBubbleDefaultBounds(s.bubbleSize, s.bubbleCorner, displayObj || activeTargetDisplay);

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

function createOrShowControlBar(targetDisplay = null) {
  const disp = targetDisplay || activeTargetDisplay || screen.getPrimaryDisplay();
  const width = annotatorState.drawing ? CONTROL_BAR_WIDTH_EXPANDED : CONTROL_BAR_WIDTH_COLLAPSED;
  const bounds = computeControlBarBounds(disp, width, 54);

  if (!controlBarWindow || controlBarWindow.isDestroyed()) {
    controlBarWindow = new BrowserWindow({
      ...bounds,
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
    controlBarWindow.setBounds(bounds);
    controlBarWindow.setContentProtection(true);
    controlBarWindow.webContents.send('controlbar:state', recordingState);
    controlBarWindow.showInactive();
  }
}

function hideControlBar() {
  if (controlBarWindow && !controlBarWindow.isDestroyed()) {
    controlBarWindow.hide();
  }
}

function broadcastAnnotatorState() {
  recordingState.annotatorDrawing = annotatorState.drawing;
  recordingState.annotatorTool = annotatorState.tool;
  recordingState.annotatorLaserFade = annotatorState.laserFade;
  if (annotatorWindow && !annotatorWindow.isDestroyed()) {
    annotatorWindow.webContents.send('annotator:state', annotatorState);
  }
  if (controlBarWindow && !controlBarWindow.isDestroyed()) {
    controlBarWindow.webContents.send('controlbar:state', recordingState);
  }
}

function setAnnotatorDrawMode(drawing) {
  annotatorState.drawing = Boolean(drawing);
  if (annotatorWindow && !annotatorWindow.isDestroyed()) {
    if (annotatorState.drawing) {
      annotatorWindow.setIgnoreMouseEvents(false);
      annotatorWindow.focus();
    } else {
      annotatorWindow.setIgnoreMouseEvents(true, { forward: true });
    }
  }
  if (controlBarWindow && !controlBarWindow.isDestroyed()) {
    const cur = controlBarWindow.getBounds();
    const targetWidth = annotatorState.drawing ? CONTROL_BAR_WIDTH_EXPANDED : CONTROL_BAR_WIDTH_COLLAPSED;
    if (cur.width !== targetWidth) {
      const disp = screen.getDisplayMatching(cur) || activeTargetDisplay || screen.getPrimaryDisplay();
      const wa = (disp && (disp.workArea || disp.bounds)) || { x: 0, y: 0, width: 1280, height: 800 };
      const centerX = cur.x + cur.width / 2;
      const clampedX = Math.max(wa.x + 8, Math.min(wa.x + wa.width - targetWidth - 8, Math.round(centerX - targetWidth / 2)));
      controlBarWindow.setBounds({ x: clampedX, y: cur.y, width: targetWidth, height: cur.height });
    }
  }
  broadcastAnnotatorState();
}

function createOrShowAnnotatorWindow({ sourceType = 'screen', region = null, displayObj = null } = {}) {
  const disp = displayObj || activeTargetDisplay || screen.getPrimaryDisplay();
  const bounds = computeAnnotatorBounds({ sourceType, region, displayObj: disp });
  annotatorState = { drawing: false, tool: annotatorState.tool || 'pen', laserFade: Boolean(annotatorState.laserFade) };

  if (!annotatorWindow || annotatorWindow.isDestroyed()) {
    annotatorWindow = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'annotator-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });
    // Must NOT have content protection so annotations composite directly into the captured video
    annotatorWindow.setContentProtection(false);
    annotatorWindow.setAlwaysOnTop(true, 'floating');
    annotatorWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    annotatorWindow.setIgnoreMouseEvents(true, { forward: true });
    annotatorWindow.loadFile(path.join(__dirname, '..', 'renderer', 'annotator.html'));
    annotatorWindow.once('ready-to-show', () => {
      if (annotatorWindow && !annotatorWindow.isDestroyed()) {
        annotatorWindow.showInactive();
        broadcastAnnotatorState();
      }
    });
  } else {
    annotatorWindow.setBounds(bounds);
    annotatorWindow.setContentProtection(false);
    annotatorWindow.setIgnoreMouseEvents(true, { forward: true });
    annotatorWindow.showInactive();
    broadcastAnnotatorState();
  }
}

function hideAnnotatorWindow() {
  annotatorState.drawing = false;
  if (annotatorWindow && !annotatorWindow.isDestroyed()) {
    annotatorWindow.setIgnoreMouseEvents(true, { forward: true });
    annotatorWindow.webContents.send('annotator:command', { action: 'clear' });
    annotatorWindow.hide();
  }
  broadcastAnnotatorState();
}

function openRegionSelector(displayId) {
  const displays = screen.getAllDisplays();
  const targetDisplay =
    (displayId ? displays.find((d) => String(d.id) === String(displayId)) : null) ||
    screen.getPrimaryDisplay();

  if (regionSelectorWindow && !regionSelectorWindow.isDestroyed()) {
    regionSelectorWindow.close();
    regionSelectorWindow = null;
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (rect) => {
      if (settled) return;
      settled = true;
      ipcMain.removeListener('region:confirm', onConfirm);
      ipcMain.removeListener('region:cancel', onCancel);
      if (regionSelectorWindow && !regionSelectorWindow.isDestroyed()) {
        regionSelectorWindow.close();
      }
      regionSelectorWindow = null;
      resolve(rect || null);
    };

    const onConfirm = (_, rect) => {
      if (!rect || rect.width < 10 || rect.height < 10) {
        finish(null);
        return;
      }
      finish({
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        displayId: String(targetDisplay.id),
        scaleFactor: targetDisplay.scaleFactor || 1
      });
    };

    const onCancel = () => finish(null);

    ipcMain.once('region:confirm', onConfirm);
    ipcMain.once('region:cancel', onCancel);

    regionSelectorWindow = new BrowserWindow({
      ...targetDisplay.bounds,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'region-selector-preload.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    regionSelectorWindow.setContentProtection(true);
    regionSelectorWindow.setAlwaysOnTop(true, 'screen-saver');
    regionSelectorWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    regionSelectorWindow.loadFile(path.join(__dirname, '..', 'renderer', 'region-selector.html'));
    regionSelectorWindow.once('ready-to-show', () => {
      if (regionSelectorWindow && !regionSelectorWindow.isDestroyed()) {
        regionSelectorWindow.webContents.send('region:init', {
          displayId: String(targetDisplay.id),
          bounds: targetDisplay.bounds,
          scaleFactor: targetDisplay.scaleFactor || 1
        });
        regionSelectorWindow.show();
        regionSelectorWindow.focus();
      }
    });
    regionSelectorWindow.on('closed', () => finish(null));
  });
}

function showCountdownWindow(seconds = 3, targetDisplay = null) {
  if (countdownPromise) {
    return countdownPromise;
  }
  countdownPromise = new Promise((resolve) => {
    const disp = targetDisplay || activeTargetDisplay || screen.getPrimaryDisplay();
    const bounds = computeCountdownBounds(disp);

    if (!countdownWindow || countdownWindow.isDestroyed()) {
      countdownWindow = new BrowserWindow({
        ...bounds,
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
    } else {
      countdownWindow.setBounds(bounds);
      countdownWindow.setContentProtection(true);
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
          countdownPromise = null;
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
  return countdownPromise;
}

function registerGlobalHotkeys(hotkeysOverride = null) {
  const s = store ? store.getSettings() : null;
  const hotkeys = hotkeysOverride || (s && s.hotkeys) || DEFAULT_HOTKEYS;
  return registerHotkeysWithRegistry(hotkeys, globalShortcut, sendRecordingCommand);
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

  const axTrusted =
    process.platform === 'darwin' ? systemPreferences.isTrustedAccessibilityClient(false) : true;

  // On macOS, if Screen Recording was granted while QuickCast was running,
  // preflight/systemPreferences may report granted while live capture remains blocked until relaunch.
  if (screenGrantedAtLaunch === null) {
    screenGrantedAtLaunch = screenStatus === 'granted' || preflightOk === true || testCaptureOk;
  }

  return buildPermissionsReport({
    platform: process.platform,
    screenStatus,
    camStatus,
    micStatus,
    preflightOk,
    testCaptureOk,
    screenGrantedAtLaunch,
    axTrusted
  });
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

  ipcMain.handle('app:checkForUpdates', () => {
    return checkForUpdates({
      currentVersion: app.getVersion(),
      openExternal: (url) => shell.openExternal(url)
    });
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
    } else if (kind === 'accessibility') {
      systemPreferences.isTrustedAccessibilityClient(true);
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
    await shell.openExternal(PERMISSION_SETTINGS_URLS[kind] || PERMISSION_SETTINGS_URLS.screen);
    return true;
  });

  ipcMain.handle('settings:update', (_, patch) => {
    const updated = store.updateSettings(patch);
    if (Object.prototype.hasOwnProperty.call(patch, 'menuBarIcon')) {
      syncTrayEnabled(Boolean(updated.menuBarIcon));
    }
    return updated;
  });

  ipcMain.handle('settings:updateHotkeys', (_, hotkeys) => {
    const prev = store.getSettings().hotkeys || { ...DEFAULT_HOTKEYS };
    const result = registerGlobalHotkeys(hotkeys);
    if (!result.ok) {
      // Restore previous working hotkeys when a conflict occurs
      registerGlobalHotkeys(prev);
      return { ...result, hotkeys: prev };
    }
    const updated = store.updateSettings({ hotkeys: result.hotkeys });
    return { ok: true, hotkeys: updated.hotkeys, conflicts: [] };
  });

  ipcMain.handle('settings:resetHotkeys', () => {
    const defaults = { ...DEFAULT_HOTKEYS };
    const result = registerGlobalHotkeys(defaults);
    const updated = store.updateSettings({ hotkeys: defaults });
    return { ...result, hotkeys: updated.hotkeys };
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

  ipcMain.handle('capture:selectRegion', (_, displayId) => {
    return openRegionSelector(displayId);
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

  ipcMain.handle('recording:prepareUI', async (_, opts = {}) => {
    if (lifecycleGuard.getStatus() === 'finalizing') {
      throw new Error('Recording is currently finalizing.');
    }
    pendingDisplaySourceId = opts.sourceId || null;

    let windowBounds = opts.windowBounds || null;
    if (!windowBounds && typeof opts.sourceId === 'string' && opts.sourceId.startsWith('window:')) {
      const cgWinId = opts.sourceId.split(':')[1];
      if (cgWinId) {
        const winInfo = await nativeHelper.getWindowInfo(cgWinId);
        if (winInfo && winInfo.exists) {
          windowBounds = { x: winInfo.x, y: winInfo.y, width: winInfo.width, height: winInfo.height };
        }
      }
    }

    activeTargetDisplay = resolveTargetDisplay({
      sourceId: opts.sourceId || '',
      sourceType: opts.sourceType || '',
      displayId: opts.displayId || '',
      displayBounds: opts.displayBounds || null,
      windowBounds,
      region: opts.region || null,
      displays: screen.getAllDisplays(),
      primaryDisplay: screen.getPrimaryDisplay(),
      getDisplayMatching: (rect) => screen.getDisplayMatching(rect)
    });

    recordingState = {
      status: opts.status || 'recording',
      elapsedSec: 0,
      micMuted: Boolean(opts.micMuted),
      cameraEnabled: Boolean(opts.cameraEnabled),
      cameraVisible: opts.cameraVisible !== false && Boolean(opts.cameraEnabled),
      annotatorDrawing: false,
      annotatorTool: annotatorState.tool || 'pen',
      annotatorLaserFade: Boolean(annotatorState.laserFade)
    };
    lifecycleGuard.setStatus(recordingState.status);
    createOrShowControlBar(activeTargetDisplay);
    createOrShowAnnotatorWindow({
      sourceType: opts.sourceType || 'screen',
      region: opts.region || null,
      displayObj: activeTargetDisplay
    });
    if (opts.cameraEnabled) {
      createOrShowBubbleWindow({
        deviceId: opts.cameraDeviceId || '',
        active: true,
        displayObj: activeTargetDisplay
      });
    } else {
      hideBubbleWindow();
    }
    if (opts.enableInputMonitor) {
      const axTrusted =
        process.platform !== 'darwin' || systemPreferences.isTrustedAccessibilityClient(false);
      if (inputMonitor) {
        inputMonitor.stop();
        inputMonitor = null;
      }
      if (axTrusted) {
        inputMonitor = nativeHelper.startInputMonitor((ev) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('input:event', ev);
          }
        });
      }
    }
    updateTrayMenu();
    return true;
  });

  ipcMain.handle('recording:runCountdown', async (_, seconds = 3) => {
    await showCountdownWindow(seconds, activeTargetDisplay);
    return true;
  });

  ipcMain.handle('recording:setState', (_, patch) => {
    recordingState = { ...recordingState, ...patch };
    lifecycleGuard.setStatus(recordingState.status);
    if (controlBarWindow && !controlBarWindow.isDestroyed()) {
      controlBarWindow.webContents.send('controlbar:state', recordingState);
    }
    if (recordingState.status === 'idle' || recordingState.status === 'finalizing') {
      hideControlBar();
      hideBubbleWindow();
      hideAnnotatorWindow();
      if (inputMonitor) {
        inputMonitor.stop();
        inputMonitor = null;
      }
    }
    updateTrayMenu();
    return recordingState;
  });

  ipcMain.handle('recording:initTemp', async (_, meta) => {
    return tempSessionManager.initSession(store.getTempDir(), meta);
  });

  ipcMain.handle('recording:appendChunk', (_, sessionId, chunkData) => {
    return tempSessionManager.appendChunk(sessionId, chunkData);
  });

  ipcMain.handle('recording:finalize', async (_, payload) => {
    const { sessionId, caseId, sourceName, sourceTitle, quality, chapters, durationHintSec } = payload;
    return tempSessionManager.finalizeSession(sessionId, async (sess) => {
      recordingState = { ...recordingState, status: 'finalizing' };
      lifecycleGuard.setStatus('finalizing');
      hideControlBar();
      hideBubbleWindow();
      hideAnnotatorWindow();
      if (inputMonitor) {
        inputMonitor.stop();
        inputMonitor = null;
      }
      updateTrayMenu();

      const emitProgress = (pct) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ffmpeg:progress', { task: 'finalize', pct });
        }
      };
      emitProgress(0);

      try {
        const saveFolder = store.getSettings().saveFolder;
        const baseName = store.buildOutputBaseName(caseId, new Date());
        const mp4Path = store.uniqueFilePath(saveFolder, baseName, '.mp4');

        const settings = store.getSettings();
        const probe = await ffmpegService.finalizeRecording({
          webmPath: sess.webmPath,
          mp4Path,
          chapters: chapters || [],
          quality: quality || '1080p',
          fps: settings.fps || 30,
          encoderMode: settings.encoderMode || 'auto',
          onProgress: emitProgress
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

        emitProgress(100);
        return entry;
      } finally {
        recordingState = { ...recordingState, status: 'idle' };
        lifecycleGuard.setStatus('idle');
        activeTargetDisplay = null;
        updateTrayMenu();
      }
    });
  });

  ipcMain.handle('recording:abortTemp', async (_, sessionId) => {
    return tempSessionManager.abortSession(sessionId);
  });

  ipcMain.handle('recovery:check', () => {
    return listRecoverableSessions(store.getTempDir(), tempSessionManager.activeSessions);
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

  ipcMain.handle('bubble:setPreview', (_, active, cfg = {}) => {
    const s = store.getSettings();
    const displayObj = cfg.displayId
      ? screen.getAllDisplays().find((d) => String(d.id) === String(cfg.displayId)) || null
      : null;
    if (active) {
      store.updateSettings({ bubbleVisible: true });
      createOrShowBubbleWindow({
        deviceId: cfg.deviceId || s.lastUsed.cameraDeviceId || '',
        active: true,
        displayObj
      });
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

  ipcMain.on('annotator:exitDraw', () => {
    setAnnotatorDrawMode(false);
  });

  ipcMain.on('controlbar:action', (_, action) => {
    if (action === 'toggleDraw') {
      setAnnotatorDrawMode(!annotatorState.drawing);
      return;
    }
    if (typeof action === 'string' && action.startsWith('annotatorTool:')) {
      const tool = action.split(':')[1];
      if (tool === 'pen' || tool === 'arrow' || tool === 'box') {
        annotatorState.tool = tool;
        if (!annotatorState.drawing) {
          setAnnotatorDrawMode(true);
        } else {
          broadcastAnnotatorState();
        }
      }
      return;
    }
    if (action === 'annotatorLaser') {
      annotatorState.laserFade = !annotatorState.laserFade;
      broadcastAnnotatorState();
      return;
    }
    if (action === 'annotatorUndo' || action === 'annotatorClear') {
      if (annotatorWindow && !annotatorWindow.isDestroyed()) {
        annotatorWindow.webContents.send('annotator:command', {
          action: action === 'annotatorUndo' ? 'undo' : 'clear'
        });
      }
      return;
    }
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
  ipcMain.handle('library:list', () =>
    syncLibraryFolder({ store, ffmpegService, thumbCacheDir: getThumbCacheDir() })
  );

  ipcMain.handle('library:syncFolder', () =>
    syncLibraryFolder({ store, ffmpegService, thumbCacheDir: getThumbCacheDir() })
  );

  ipcMain.handle('library:pickImportFiles', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import MP4 Recordings',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'MP4 Video', extensions: ['mp4'] }]
    });
    if (res.canceled || !Array.isArray(res.filePaths)) return [];
    return res.filePaths;
  });

  ipcMain.handle('library:importFiles', (_, filePaths) =>
    importMp4Files({ filePaths, store, ffmpegService, thumbCacheDir: getThumbCacheDir() })
  );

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

  ipcMain.handle('editor:getWaveform', (_, filePath, buckets = 160) =>
    ffmpegService.getWaveform(filePath, buckets)
  );

  ipcMain.handle('editor:detectSilences', (_, payload) => ffmpegService.detectSilences(payload));

  ipcMain.handle('editor:export', async (_, payload) => {
    const { recordingId, inputPath, trimStart, trimEnd, cuts, blurs, chapters, preset } = payload;
    const dir = path.dirname(inputPath);
    const origBase = path.basename(inputPath, path.extname(inputPath));
    const suffix = preset === 'email' ? ' - edited (email)' : ' - edited';
    const outputPath = store.uniqueFilePath(dir, `${origBase}${suffix}`, '.mp4');

    const controller = new AbortController();
    activeExportController = controller;

    const settings = store.getSettings();
    let result;
    try {
      result = await ffmpegService.exportEditedVideo({
        inputPath,
        outputPath,
        trimStart,
        trimEnd,
        cuts,
        blurs,
        chapters,
        preset,
        fps: settings.fps || 30,
        encoderMode: settings.encoderMode || 'auto',
        signal: controller.signal,
        onProgress: (pct) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('ffmpeg:progress', { task: 'export', pct });
          }
        }
      });
    } catch (err) {
      if (err && (err.cancelled || err.name === 'AbortError')) {
        return { cancelled: true };
      }
      throw err;
    } finally {
      if (activeExportController === controller) {
        activeExportController = null;
      }
    }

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

    const controller = new AbortController();
    activeExportController = controller;

    try {
      const res = await ffmpegService.exportGif({
        inputPath,
        outputPath,
        trimStart,
        trimEnd,
        cuts,
        blurs,
        signal: controller.signal,
        onProgress: (pct) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('ffmpeg:progress', { task: 'gif', pct });
          }
        }
      });
      return res;
    } catch (err) {
      if (err && (err.cancelled || err.name === 'AbortError')) {
        return { cancelled: true };
      }
      throw err;
    } finally {
      if (activeExportController === controller) {
        activeExportController = null;
      }
    }
  });

  ipcMain.handle('editor:cancelExport', () => {
    if (activeExportController) {
      activeExportController.abort();
      activeExportController = null;
      return { cancelled: true };
    }
    return { cancelled: false };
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
  tempSessionManager.closeAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || !store || !store.getSettings().menuBarIcon) {
    app.quit();
  }
});
