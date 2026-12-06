const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');

function readRenderer(name) {
  return fs.readFileSync(path.join(RENDERER_DIR, name), 'utf8');
}

function createMockElement(tag = 'div', id = '') {
  const listeners = {};
  const classSet = new Set();
  const attrs = {};
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    checked: false,
    disabled: false,
    paused: true,
    currentTime: 0,
    duration: 20,
    videoWidth: 1280,
    videoHeight: 720,
    readyState: 4,
    src: '',
    srcObject: null,
    clientWidth: 800,
    clientHeight: 450,
    width: 800,
    height: 450,
    children: [],
    dataset: {},
    style: {},
    classList: {
      add: (...cls) => cls.forEach((c) => classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) classSet.delete(c);
          else classSet.add(c);
        } else if (force) {
          classSet.add(c);
        } else {
          classSet.delete(c);
        }
      },
      contains: (c) => classSet.has(c)
    },
    setAttribute: (k, v) => {
      attrs[k] = String(v);
    },
    getAttribute: (k) => attrs[k] ?? null,
    addEventListener: (ev, cb) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(cb);
    },
    dispatchEvent: async (ev) => {
      const eventObj = typeof ev === 'string' ? { type: ev } : ev;
      eventObj.preventDefault = eventObj.preventDefault || (() => {});
      eventObj.stopPropagation = eventObj.stopPropagation || (() => {});
      const list = listeners[eventObj.type] || [];
      for (const cb of list) {
        await cb(eventObj);
      }
    },
    click: async () => {
      await el.dispatchEvent({ type: 'click', target: el });
    },
    closest: () => null,
    querySelector: () => createMockElement('div'),
    querySelectorAll: () => [],
    appendChild: (child) => {
      el.children.push(child);
      return child;
    },
    remove: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 450 }),
    getContext: () => ({
      clearRect: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      drawImage: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      arc: () => {},
      clip: () => {},
      stroke: () => {},
      fill: () => {},
      translate: () => {},
      scale: () => {},
      setLineDash: () => {},
      measureText: () => ({ width: 40 }),
      fillText: () => {},
      moveTo: () => {},
      arcTo: () => {},
      closePath: () => {}
    }),
    captureStream: () => ({
      getVideoTracks: () => [{ kind: 'video', readyState: 'live', stop: () => {} }]
    }),
    play: async () => {
      el.paused = false;
      await el.dispatchEvent('play');
    },
    pause: () => {
      el.paused = true;
    },
    load: () => {}
  };
  return el;
}

function createDomSandbox() {
  const elements = new Map();
  const windowListeners = {};
  const docListeners = {};

  const getEl = (id) => {
    if (!elements.has(id)) {
      const tag = id.includes('Video') ? 'video' : id.includes('Canvas') ? 'canvas' : id.includes('Input') ? 'input' : 'div';
      elements.set(id, createMockElement(tag, id));
    }
    return elements.get(id);
  };

  // Pre-seed known IDs with appropriate defaults
  getEl('editorView').classList.add('hidden');
  getEl('libraryEmpty').classList.add('hidden');
  getEl('librarySearchEmpty').classList.add('hidden');
  getEl('audioWarningBanner').classList.add('hidden');
  getEl('recordingProgressCard').classList.add('hidden');
  getEl('editorProgressCard').classList.add('hidden');
  getEl('settingsModal').classList.add('hidden');
  getEl('permissionsModal').classList.add('hidden');
  getEl('welcomeModal').classList.add('hidden');
  getEl('selfTestModal').classList.add('hidden');
  getEl('recoveryModal').classList.add('hidden');
  getEl('postRecordBanner').classList.add('hidden');
  getEl('permWarningBanner').classList.add('hidden');
  getEl('toastBar').classList.add('hidden');

  const document = {
    documentElement: createMockElement('html'),
    activeElement: null,
    getElementById: (id) => getEl(id),
    querySelectorAll: () => [],
    createElement: (tag) => createMockElement(tag),
    addEventListener: (ev, cb) => {
      docListeners[ev] = docListeners[ev] || [];
      docListeners[ev].push(cb);
    },
    dispatchEvent: async (ev) => {
      const list = docListeners[ev.type] || [];
      for (const cb of list) await cb(ev);
    }
  };

  const windowObj = {
    document,
    location: { href: 'file://index.html' },
    prompt: () => 'renamed-clip',
    confirm: () => true,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    addEventListener: (ev, cb) => {
      windowListeners[ev] = windowListeners[ev] || [];
      windowListeners[ev].push(cb);
    },
    dispatchEvent: async (ev) => {
      const eventObj = typeof ev === 'string' ? { type: ev } : ev;
      eventObj.preventDefault = eventObj.preventDefault || (() => {});
      const list = windowListeners[eventObj.type] || [];
      for (const cb of list) await cb(eventObj);
    }
  };
  windowObj.window = windowObj;

  return { elements, getEl, document, windowObj };
}

test('Req 1 & 10: Strict CSP (connect-src none), zero emoji icons, vendor-neutral copy, accessible handles', () => {
  const indexHtml = readRenderer('index.html');
  const controlbarHtml = readRenderer('controlbar.html');
  const allFiles = ['index.html', 'controlbar.html', 'app.js', 'editor.js', 'recorder-engine.js', 'controlbar.js'];

  assert.match(indexHtml, /Content-Security-Policy[^>]*connect-src\s+'none'/i);
  assert.match(controlbarHtml, /Content-Security-Policy[^>]*connect-src\s+'none'/i);

  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const vendorRegex = /\b(loom|obs|screenstudio|screen\s+studio|camtasia|screenflow)\b/i;

  for (const file of allFiles) {
    const text = readRenderer(file);
    assert.equal(emojiRegex.test(text), false, `Found emoji in ${file}`);
    assert.equal(vendorRegex.test(text), false, `Found third-party recorder reference in ${file}`);
  }

  assert.match(indexHtml, /id="trimStartHandle"[^>]*tabindex="0"/);
  assert.match(indexHtml, /id="trimEndHandle"[^>]*tabindex="0"/);
  assert.match(indexHtml, /id="edCancelExportBtn"/);
  assert.match(indexHtml, /id="setCheckUpdatesBtn"/);
});

test('Req 2: Safe Rename & Delete releases <video> handle before IPC and restores playback position on rename', async () => {
  const { document, windowObj, getEl } = createDomSandbox();
  const callOrder = [];
  const video = getEl('editorVideo');
  const origPause = video.pause.bind(video);
  const origLoad = video.load.bind(video);
  video.pause = () => {
    callOrder.push('pause');
    origPause();
  };
  video.load = () => {
    callOrder.push(`load:${video.src}`);
    origLoad();
  };

  const api = {
    probeVideo: async () => ({ durationSec: 25, width: 1280, height: 720, chapters: [] }),
    renameRecording: async (id, newName) => {
      callOrder.push(`rename:${video.src}`);
      return {
        id,
        fileName: `${newName}.mp4`,
        filePath: `/tmp/${newName}.mp4`,
        durationSec: 25,
        sizeBytes: 1024,
        width: 1280,
        height: 720
      };
    },
    deleteRecording: async () => {
      callOrder.push(`delete:${video.src}`);
    },
    onProgress: () => () => {}
  };

  vm.runInNewContext(readRenderer('editor.js'), {
    window: windowObj,
    document,
    getComputedStyle: windowObj.getComputedStyle,
    console
  });

  const editor = new windowObj.QuickCastEditor(api, () => {}, () => {});
  await editor.loadRecording({
    id: 'rec-1',
    fileName: 'original.mp4',
    filePath: '/tmp/original.mp4',
    durationSec: 25,
    sizeBytes: 1024,
    width: 1280,
    height: 720
  });

  video.paused = false;
  video.currentTime = 12.4;

  await getEl('edRenameBtn').click();

  assert.equal(callOrder[0], 'pause');
  assert.equal(callOrder[1], 'load:');
  assert.equal(callOrder[2], 'rename:');
  assert.equal(video.src, 'file:///tmp/renamed-clip.mp4');
  // Simulate loadedmetadata firing after src reload
  await video.dispatchEvent('loadedmetadata');
  assert.equal(video.currentTime, 12.4);

  callOrder.length = 0;
  await getEl('edDeleteBtn').click();
  assert.equal(callOrder[0], 'pause');
  assert.equal(callOrder[1], 'load:');
  assert.equal(callOrder[2], 'delete:');
  assert.equal(editor.recording, null);
});

test('Req 3: Mid-recording Camera Toggle enables camBtn in controlbar and composites webcam onto canvas', async () => {
  // 1. Controlbar allows toggling camera even when cameraEnabled started false
  const cbDom = createDomSandbox();
  const sentActions = [];
  let stateCb = null;
  cbDom.windowObj.controlBarApi = {
    onState: (cb) => { stateCb = cb; },
    dragDelta: () => {},
    sendAction: (act) => sentActions.push(act)
  };
  vm.runInNewContext(readRenderer('controlbar.js'), {
    window: cbDom.windowObj,
    document: cbDom.document
  });
  stateCb({ elapsedSec: 5, status: 'recording', micMuted: false, cameraEnabled: false, cameraVisible: false });
  assert.equal(cbDom.getEl('camBtn').disabled, false);
  await cbDom.getEl('camBtn').click();
  assert.deepEqual(sentActions, ['toggle-camera']);

  // 2. RecorderEngine attaches camStream mid-recording and draws it onto canvas
  const recDom = createDomSandbox();
  let drawCalls = 0;
  const origCreate = recDom.document.createElement.bind(recDom.document);
  recDom.document.createElement = (tag) => {
    const el = origCreate(tag);
    if (tag === 'canvas') {
      el.getContext = () => ({
        fillRect: () => {},
        drawImage: () => { drawCalls += 1; },
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        arc: () => {},
        clip: () => {},
        stroke: () => {},
        translate: () => {},
        scale: () => {}
      });
    }
    return el;
  };

  let camRequests = 0;
  const fakeTrack = { kind: 'video', readyState: 'live', stop: () => {}, onended: null };
  const fakeStream = {
    getTracks: () => [fakeTrack],
    getVideoTracks: () => [fakeTrack],
    getAudioTracks: () => []
  };

  const api = {
    onInputEvent: () => () => {},
    onBubbleGeometry: () => () => {},
    getDisplays: async () => [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
    prepareRecordingUI: async () => {},
    initTempSession: async () => ({ sessionId: 's-1' }),
    appendTempChunk: async () => {},
    finalizeTempSession: async () => ({ id: 'rec-1', fileName: 'out.mp4', filePath: '/tmp/out.mp4', durationSec: 2, sizeBytes: 100, width: 1280, height: 720 }),
    setRecordingState: () => {},
    updateBubbleConfig: async () => {},
    setBubbleStreamActive: async () => {}
  };

  class FakeWorker {
    postMessage() {}
    terminate() {}
  }
  class FakeAudioContext {
    createMediaStreamDestination() { return { stream: { getAudioTracks: () => [] } }; }
    createOscillator() { return { connect: () => {}, start: () => {} }; }
    createGain() { return { gain: { value: 0 }, connect: () => {} }; }
    close() { return Promise.resolve(); }
  }
  class FakeMediaRecorder {
    constructor() { this.state = 'inactive'; }
    static isTypeSupported() { return true; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); }
  }

  vm.runInNewContext(readRenderer('recorder-engine.js'), {
    window: recDom.windowObj,
    document: recDom.document,
    navigator: {
      mediaDevices: {
        getUserMedia: async (c) => {
          if (c.video && !c.video.mandatory) camRequests += 1;
          return fakeStream;
        },
        enumerateDevices: async () => []
      }
    },
    Worker: FakeWorker,
    AudioContext: FakeAudioContext,
    MediaRecorder: FakeMediaRecorder,
    MediaStream: class { constructor(t) { this.tracks = t || []; } getAudioTracks() { return []; } },
    performance: { now: () => 1000 },
    setInterval,
    clearInterval,
    console
  });

  const engine = new recDom.windowObj.RecorderEngine(api);
  await engine.start({
    captureMode: 'screen',
    sourceId: 'screen:1',
    displayId: '1',
    cameraEnabled: false,
    micEnabled: false,
    computerAudio: false,
    countdown: false
  });

  assert.equal(engine.cameraEnabled, false);
  await engine.toggleCamera({ cameraDeviceId: 'cam-1' });
  assert.equal(camRequests, 1);
  assert.equal(engine.cameraEnabled, true);
  assert.equal(engine.bubbleGeometry.visible, true);

  drawCalls = 0;
  engine._drawCompositeFrame();
  assert.equal(drawCalls, 2, 'Expected both screenVideo and camVideo to be drawn onto canvas');
  await engine.stop();
});

test('Req 4, 5, 6, 8, 9: App re-entrancy guard, auto-stop progress, audio fallback warning, pause on tab switch, empty search, manual update check', async () => {
  const { document, windowObj, getEl } = createDomSandbox();
  let startCount = 0;
  let updateCheckCalls = 0;
  let progressCb = null;
  let controlCmdCb = null;
  let blockPerms = false;
  let triggerPerms = null;

  const api = {
    getBootstrap: async () => ({
      settings: {
        saveFolder: '/tmp',
        firstRunCompleted: true,
        bubbleSize: 'M',
        bubbleCorner: 'bottom-right',
        bubbleMirrored: true,
        lastUsed: {
          captureMode: 'screen',
          sourceId: 'screen:1',
          quality: '1080p',
          cameraEnabled: false,
          micEnabled: false,
          computerAudio: true,
          countdown: false
        }
      },
      presets: [],
      library: [
        { id: '1', fileName: 'demo.mp4', filePath: '/tmp/demo.mp4', createdAt: Date.now(), durationSec: 10, sizeBytes: 1000, width: 1280, height: 720 }
      ],
      permissions: {
        screen: { granted: true, needsRelaunch: false },
        camera: { granted: true },
        microphone: { granted: true }
      }
    }),
    getPermissionsStatus: () => {
      if (blockPerms) {
        blockPerms = false;
        return new Promise((resolve) => {
          triggerPerms = resolve;
        });
      }
      return Promise.resolve({ screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } });
    },
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: false }),
    getDisplays: async () => [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
    getDesktopSources: async () => [{ id: 'screen:1', name: 'Main Display', display_id: '1' }],
    listLibrary: async () => [
      { id: '1', fileName: 'demo.mp4', filePath: '/tmp/demo.mp4', createdAt: Date.now(), durationSec: 10, sizeBytes: 1000, width: 1280, height: 720 }
    ],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    probeVideo: async () => ({ durationSec: 10, width: 1280, height: 720, chapters: [] }),
    checkForUpdates: async () => {
      updateCheckCalls += 1;
      return { upToDate: true, currentVersion: '1.0.1' };
    },
    onProgress: (cb) => { progressCb = cb; return () => {}; },
    onControlCommand: (cb) => { controlCmdCb = cb; return () => {}; },
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  let fakeRecorderInstance = null;
  class StubRecorderEngine {
    constructor() {
      this.state = 'idle';
      this.onStateChange = () => {};
      this.onElapsed = () => {};
      this.onNotice = () => {};
      this.onAudioWarning = () => {};
      this.onAutoStop = null;
      fakeRecorderInstance = this;
    }
    async start() {
      startCount += 1;
      this.state = 'recording';
      this.onStateChange('recording');
      this.onAudioWarning('Computer audio loopback is unavailable on this macOS setup and BlackHole was not detected. Recording with microphone only.');
    }
    async stop() {
      this.state = 'finalizing';
      this.onStateChange('finalizing');
      progressCb({ task: 'finalize', pct: 55 });
      const entry = { id: '2', fileName: 'auto.mp4', filePath: '/tmp/auto.mp4', durationSec: 4, sizeBytes: 500, width: 1280, height: 720 };
      this.state = 'idle';
      this.onStateChange('idle');
      return entry;
    }
    async toggleCamera() {}
  }

  let editorPausedCalls = 0;
  class StubEditor {
    constructor() {
      this.recording = null;
      this.video = { paused: false, pause: () => { editorPausedCalls += 1; this.paused = true; } };
    }
    loadRecording(entry) { this.recording = entry; }
    pause() { if (!this.video.paused) this.video.pause(); }
  }

  windowObj.quickcast = api;
  windowObj.RecorderEngine = StubRecorderEngine;
  windowObj.QuickCastEditor = StubEditor;

  vm.runInNewContext(readRenderer('app.js'), {
    window: windowObj,
    document,
    RecorderEngine: StubRecorderEngine,
    QuickCastEditor: StubEditor,
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    console
  });

  await windowObj.dispatchEvent('DOMContentLoaded');

  // Req 9: Never auto-checks for updates on startup
  assert.equal(updateCheckCalls, 0);
  await getEl('setCheckUpdatesBtn').click();
  assert.equal(updateCheckCalls, 1);

  // Req 8: Empty search shows #librarySearchEmpty, not #libraryEmpty
  getEl('librarySearchInput').value = 'nonexistent-query';
  await getEl('librarySearchInput').dispatchEvent('input');
  assert.equal(getEl('librarySearchEmpty').classList.contains('hidden'), false);
  assert.equal(getEl('libraryEmpty').classList.contains('hidden'), true);

  // Req 4: Re-entrancy guard during async permission check before start
  blockPerms = true;
  const p1 = getEl('bigRecordBtn').click();
  const p2 = getEl('bigRecordBtn').click();
  triggerPerms({ screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } });
  await Promise.all([p1, p2]);
  assert.equal(startCount, 1, 'Overlapping start triggers must be guarded');

  // Req 5: Explicit audio fallback warning banner visible
  assert.equal(getEl('audioWarningBanner').classList.contains('hidden'), false);
  assert.match(getEl('audioWarningText').textContent, /microphone only/i);

  // Req 4: Auto-stop triggers progress card & finalizes into editor
  await fakeRecorderInstance.onAutoStop();
  assert.equal(getEl('recordingProgressFill').style.width, '55%');
  assert.equal(getEl('recordingProgressPct').textContent, '55%');

  // Req 6: Leaving Editor pauses playback
  editorPausedCalls = 0;
  await getEl('navHomeBtn').click();
  assert.equal(editorPausedCalls, 1);

  await getEl('btnOpenSettings').click();
  assert.equal(editorPausedCalls, 2);
});

test('Req 7: Editor keyboard controls (Space, Left/Right, Shift+Arrows, Trim handle arrows, Esc) and Cancel Export', async () => {
  const { document, windowObj, getEl } = createDomSandbox();
  let cancelCalls = 0;
  const api = {
    probeVideo: async () => ({ durationSec: 30, width: 1280, height: 720, chapters: [] }),
    cancelExport: async () => { cancelCalls += 1; },
    onProgress: () => () => {}
  };

  vm.runInNewContext(readRenderer('editor.js'), {
    window: windowObj,
    document,
    getComputedStyle: windowObj.getComputedStyle,
    console
  });

  const editor = new windowObj.QuickCastEditor(api, () => {}, () => {});
  await editor.loadRecording({
    id: 'rec-k',
    fileName: 'keys.mp4',
    filePath: '/tmp/keys.mp4',
    durationSec: 30,
    sizeBytes: 1024,
    width: 1280,
    height: 720
  });

  // Make editorView visible
  getEl('editorView').classList.remove('hidden');

  // Space toggles play/pause
  await windowObj.dispatchEvent({ type: 'keydown', key: ' ', code: 'Space', target: document.documentElement });
  assert.equal(editor.video.paused, false);
  await windowObj.dispatchEvent({ type: 'keydown', key: ' ', code: 'Space', target: document.documentElement });
  assert.equal(editor.video.paused, true);

  // ArrowRight seeks +1s, Shift+ArrowRight seeks +5s, ArrowLeft seeks -1s
  editor.video.currentTime = 10;
  await windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: document.documentElement });
  assert.equal(editor.video.currentTime, 11);
  await windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowRight', shiftKey: true, target: document.documentElement });
  assert.equal(editor.video.currentTime, 16);
  await windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', target: document.documentElement });
  assert.equal(editor.video.currentTime, 15);

  // Focused trim handle arrow adjustment
  document.activeElement = getEl('trimStartHandle');
  await windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowRight', shiftKey: true, target: getEl('trimStartHandle') });
  assert.equal(editor.trimStart, 1);
  document.activeElement = null;

  // Esc exits blur-draw mode
  await getEl('edToggleDrawBlurBtn').click();
  assert.equal(editor.isDrawingBlur, true);
  await windowObj.dispatchEvent({ type: 'keydown', key: 'Escape', target: document.documentElement });
  assert.equal(editor.isDrawingBlur, false);

  // Cancel export button
  await getEl('edCancelExportBtn').click();
  assert.equal(cancelCalls, 1);
});
