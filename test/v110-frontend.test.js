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
    videoWidth: 1920,
    videoHeight: 1080,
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
    querySelectorAll: (sel) => (sel === 'input' ? [createMockElement('input'), createMockElement('input')] : []),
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
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      arcTo: () => {},
      closePath: () => {},
      clip: () => {},
      stroke: () => {},
      fill: () => {},
      translate: () => {},
      scale: () => {},
      setTransform: () => {},
      setLineDash: () => {},
      measureText: () => ({ width: 40 }),
      fillText: () => {},
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      globalAlpha: 1
    }),
    captureStream: () => ({ getVideoTracks: () => [{ id: 'v1' }] }),
    play: async () => {},
    pause: () => {},
    load: () => {}
  };
  return el;
}

test('v1.1.0 Design & Security: Strict CSP, zero literal hexes outside tokens.css, zero emoji icons', () => {
  const htmlFiles = fs.readdirSync(RENDERER_DIR).filter((f) => f.endsWith('.html'));
  assert.ok(htmlFiles.includes('region-selector.html'), 'region-selector.html must exist');
  assert.ok(htmlFiles.includes('annotator.html'), 'annotator.html must exist');

  for (const file of htmlFiles) {
    const content = readRenderer(file);
    assert.match(content, /connect-src\s+'none'/, `${file} must have strict CSP connect-src 'none'`);
  }

  const styleFiles = fs.readdirSync(RENDERER_DIR).filter((f) => (f.endsWith('.html') || f.endsWith('.css')) && f !== 'tokens.css');
  for (const file of styleFiles) {
    const content = readRenderer(file);
    const hexMatches = content.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    assert.equal(hexMatches.length, 0, `${file} must not contain literal hex colors outside tokens.css: ${hexMatches.join(', ')}`);
  }

  const allFiles = fs.readdirSync(RENDERER_DIR).filter((f) => f.endsWith('.html') || f.endsWith('.js'));
  const emojiRegex = /[\u{1F300}-\u{1FAFF}]/u;
  for (const file of allFiles) {
    const content = readRenderer(file);
    assert.equal(emojiRegex.test(content), false, `${file} must not contain emoji icons`);
  }
});

test('v1.1.0 Feature 1: Custom Region selector overlay & RecorderEngine region cropping', async () => {
  const indexHtml = readRenderer('index.html');
  assert.match(indexHtml, /data-mode="region"/, 'index.html must include Region capture mode button');

  const regHtml = readRenderer('region-selector.html');
  assert.match(regHtml, /Atkinson Hyperlegible Mono|--font-mono/, 'region-selector.html must use Atkinson Hyperlegible Mono for dimensions');
  assert.match(regHtml, /region-selector\.js/, 'region-selector.html must load region-selector.js');

  const regJs = readRenderer('region-selector.js');
  let confirmed = null;
  let cancelled = false;
  let initCb = null;
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, createMockElement('div', id));
    return elements.get(id);
  };
  const winListeners = {};
  const ctx = {
    document: {
      getElementById: getEl,
      addEventListener: (ev, cb) => {
        winListeners[ev] = winListeners[ev] || [];
        winListeners[ev].push(cb);
      }
    },
    window: {
      addEventListener: (ev, cb) => {
        winListeners[ev] = winListeners[ev] || [];
        winListeners[ev].push(cb);
      },
      regionSelectorApi: {
        onInit: (cb) => { initCb = cb; },
        confirm: (rect) => { confirmed = rect; },
        cancel: () => { cancelled = true; }
      }
    }
  };
  ctx.window.document = ctx.document;
  vm.runInNewContext(regJs, ctx);
  assert.ok(initCb, 'region-selector.js must register onInit');
  initCb({ displayId: 1, bounds: { x: 100, y: 50, width: 1920, height: 1080 }, scaleFactor: 2 });

  const overlay = getEl('regionOverlay');
  await overlay.dispatchEvent({ type: 'mousedown', clientX: 120, clientY: 80 });
  await (winListeners.mousemove?.[0]?.({ clientX: 520, clientY: 380 }) || overlay.dispatchEvent({ type: 'mousemove', clientX: 520, clientY: 380 }));
  await (winListeners.mouseup?.[0]?.({ clientX: 520, clientY: 380 }) || overlay.dispatchEvent({ type: 'mouseup', clientX: 520, clientY: 380 }));

  assert.ok(confirmed, 'Releasing drag should confirm region');
  assert.equal(confirmed.width, 400);
  assert.equal(confirmed.height, 300);
  assert.equal(confirmed.displayId, 1);

  await winListeners.keydown?.[0]?.({ key: 'Escape', preventDefault: () => {} });
  assert.equal(cancelled, true, 'Escape should cancel region selection');

  // Verify RecorderEngine supports region cropping & sourceType: 'region'
  const engineCode = readRenderer('recorder-engine.js');
  let preparedOpts = null;
  const drawCalls = [];
  const engCtx = {
    window: {},
    document: {
      createElement: (tag) => {
        const el = createMockElement(tag);
        if (tag === 'canvas') {
          el.getContext = () => ({
            fillRect: () => {},
            drawImage: (...args) => drawCalls.push(args),
            save: () => {},
            restore: () => {},
            beginPath: () => {},
            arc: () => {},
            clip: () => {},
            stroke: () => {},
            fillStyle: '',
            strokeStyle: ''
          });
        }
        return el;
      }
    },
    navigator: {
      mediaDevices: {
        getUserMedia: async () => ({
          getVideoTracks: () => [{ id: 'v', onended: null }],
          getAudioTracks: () => []
        })
      }
    },
    MediaStream: function (tracks) {
      return { getVideoTracks: () => tracks || [], getAudioTracks: () => [] };
    },
    AudioContext: function () {
      return {
        createMediaStreamDestination: () => ({ stream: { getAudioTracks: () => [] } }),
        createOscillator: () => ({ connect: () => {}, start: () => {} }),
        createGain: () => ({ gain: { value: 0 }, connect: () => {} }),
        close: async () => {}
      };
    },
    MediaRecorder: Object.assign(
      function () {
        return { start: () => {}, stop: () => {}, state: 'recording' };
      },
      { isTypeSupported: () => true }
    ),
    Worker: function () {
      return { postMessage: () => {}, terminate: () => {} };
    },
    performance: { now: () => 1000 },
    setInterval: () => 1,
    clearInterval: () => {},
    Date,
    Math,
    Uint8Array
  };
  vm.runInNewContext(engineCode, engCtx);
  const engine = new engCtx.window.RecorderEngine({
    getDisplays: async () => [{ id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
    prepareRecordingUI: async (o) => { preparedOpts = o; },
    initTempSession: async () => ({ sessionId: 's1' }),
    setRecordingState: async () => {},
    appendTempChunk: async () => {},
    abortTempSession: async () => {},
    onInputEvent: () => () => {},
    onBubbleGeometry: () => () => {}
  });
  await engine.start({
    captureMode: 'region',
    sourceId: 'screen:1:0',
    displayId: 1,
    region: { x: 200, y: 100, width: 640, height: 480, displayId: 1, scaleFactor: 1 },
    fps: 60,
    quality: '1080p',
    cameraEnabled: false,
    micEnabled: false,
    countdown: false
  });
  assert.equal(preparedOpts.sourceType, 'region');
  assert.equal(preparedOpts.region.width, 640);
  assert.equal(engine.fps, 60);
  assert.ok(drawCalls.some((args) => args.length === 9 && args[3] === 640 && args[4] === 480), 'drawImage must crop to region 640x480');
});

test('v1.1.0 Feature 2, 3, 4: Live Camera Bubble preview, Customizable Hotkeys UI, 60fps + Encoder toggle', async () => {
  const indexHtml = readRenderer('index.html');
  assert.match(indexHtml, /id="fpsSeg"/, 'index.html must have 30/60 fps segmented toggle');
  assert.match(indexHtml, /data-fps="60"/, 'index.html must have 60 fps option');
  assert.match(indexHtml, /id="setEncoderMode"/, 'index.html must have encoder mode select in Settings');
  assert.match(indexHtml, /id="resetHotkeysBtn"/, 'index.html must have Reset Defaults button for hotkeys');
  assert.match(indexHtml, /data-hotkey-action="startStop"/, 'index.html must have startStop hotkey capture control');
  assert.match(indexHtml, /data-hotkey-action="pauseResume"/, 'index.html must have pauseResume hotkey capture control');
  assert.match(indexHtml, /data-hotkey-action="chapterMarker"/, 'index.html must have chapterMarker hotkey capture control');

  const appJs = readRenderer('app.js');
  assert.match(appJs, /setBubblePreview/, 'app.js must call setBubblePreview for live camera bubble preview');
  assert.match(appJs, /updateHotkeys/, 'app.js must call updateHotkeys');
  assert.match(appJs, /resetHotkeys/, 'app.js must call resetHotkeys');
  assert.match(appJs, /encoderMode/, 'app.js must persist encoderMode');
});

test('v1.1.0 Feature 5: On-Screen Annotations in controlbar & annotator.html', async () => {
  const cbHtml = readRenderer('controlbar.html');
  assert.match(cbHtml, /id="drawBtn"/, 'controlbar.html must have Draw toggle button');
  assert.match(cbHtml, /data-annotator-tool="pen"/, 'controlbar.html must have Pen tool');
  assert.match(cbHtml, /data-annotator-tool="arrow"/, 'controlbar.html must have Arrow tool');
  assert.match(cbHtml, /data-annotator-tool="box"/, 'controlbar.html must have Box tool');
  assert.match(cbHtml, /id="laserBtn"/, 'controlbar.html must have Laser Fade toggle');
  assert.match(cbHtml, /id="undoDrawBtn"/, 'controlbar.html must have Undo button');
  assert.match(cbHtml, /id="clearDrawBtn"/, 'controlbar.html must have Clear button');

  const cbJs = readRenderer('controlbar.js');
  const sentActions = [];
  const cbEls = new Map();
  const getCbEl = (id) => {
    if (!cbEls.has(id)) cbEls.set(id, createMockElement('button', id));
    return cbEls.get(id);
  };
  let cbStateCb = null;
  const cbCtx = {
    document: {
      getElementById: getCbEl,
      querySelectorAll: () => []
    },
    window: {
      addEventListener: () => {},
      controlBarApi: {
        onState: (cb) => { cbStateCb = cb; },
        sendAction: (a) => sentActions.push(a),
        dragDelta: () => {}
      }
    }
  };
  vm.runInNewContext(cbJs, cbCtx);
  await getCbEl('drawBtn').click();
  await getCbEl('laserBtn').click();
  await getCbEl('undoDrawBtn').click();
  await getCbEl('clearDrawBtn').click();
  assert.ok(sentActions.includes('toggleDraw'), 'drawBtn click sends toggleDraw');
  assert.ok(sentActions.includes('annotatorLaser'), 'laserBtn click sends annotatorLaser');
  assert.ok(sentActions.includes('annotatorUndo'), 'undoDrawBtn click sends annotatorUndo');
  assert.ok(sentActions.includes('annotatorClear'), 'clearDrawBtn click sends annotatorClear');
  assert.ok(cbStateCb, 'controlbar.js registers onState');

  const annHtml = readRenderer('annotator.html');
  assert.match(annHtml, /annotator\.js/, 'annotator.html must load annotator.js');
  const annJs = readRenderer('annotator.js');
  let exitCalled = false;
  let annCmdCb = null;
  const annWinListeners = {};
  const annCanvas = createMockElement('canvas', 'annotatorCanvas');
  const annCtx = {
    document: {
      getElementById: () => annCanvas,
      addEventListener: (ev, cb) => {
        annWinListeners[ev] = annWinListeners[ev] || [];
        annWinListeners[ev].push(cb);
      }
    },
    window: {
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      addEventListener: (ev, cb) => {
        annWinListeners[ev] = annWinListeners[ev] || [];
        annWinListeners[ev].push(cb);
      },
      requestAnimationFrame: () => 1,
      annotatorApi: {
        onState: () => {},
        onCommand: (cb) => { annCmdCb = cb; },
        exitDraw: () => { exitCalled = true; }
      }
    },
    performance: { now: () => 1000 },
    getComputedStyle: () => ({ getPropertyValue: () => '#F2B233' })
  };
  annCtx.window.document = annCtx.document;
  vm.runInNewContext(annJs, annCtx);
  assert.ok(annCmdCb, 'annotator.js must register onCommand');
  await annWinListeners.keydown?.[0]?.({ key: 'Escape', preventDefault: () => {} });
  assert.equal(exitCalled, true, 'Escape in annotator must call exitDraw()');
});

test('v1.1.0 Feature 6: Editor waveform, hover tooltip, unsaved guard, interactive blur move/resize, Import MP4 & Drag-and-Drop', async () => {
  const indexHtml = readRenderer('index.html');
  assert.match(indexHtml, /id="timelineWaveformCanvas"/, 'index.html must have timelineWaveformCanvas');
  assert.match(indexHtml, /id="timelineHoverTooltip"/, 'index.html must have timelineHoverTooltip');
  assert.match(indexHtml, /id="libraryImportBtn"/, 'index.html must have Import MP4 button');

  const editorJs = readRenderer('editor.js');
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, createMockElement('div', id));
    return els.get(id);
  };
  let waveformRequested = false;
  let confirmCalls = 0;
  const edCtx = {
    window: {
      addEventListener: () => {},
      confirm: () => {
        confirmCalls += 1;
        return false;
      }
    },
    document: {
      getElementById: getEl,
      documentElement: {},
      createElement: (tag) => createMockElement(tag),
      addEventListener: () => {}
    },
    getComputedStyle: () => ({ getPropertyValue: () => '#68B5FA' }),
    requestAnimationFrame: () => 1
  };
  vm.runInNewContext(editorJs, edCtx);
  const editor = new edCtx.window.QuickCastEditor({
    getWaveform: async () => {
      waveformRequested = true;
      return { peaks: [0.1, 0.5, 0.9, 0.2] };
    },
    probeVideo: async () => ({ durationSec: 20, width: 1280, height: 720 }),
    onProgress: () => () => {}
  }, () => {}, () => {});

  await editor.loadRecording({
    id: 'r1',
    fileName: 'test.mp4',
    filePath: '/tmp/test.mp4',
    durationSec: 20,
    chapters: []
  });
  assert.equal(waveformRequested, true, 'loadRecording must request waveform');
  assert.equal(editor.hasUnsavedEdits(), false, 'freshly loaded recording has no unsaved edits');

  // Add a blur and check unsaved guard
  editor.blurs.push({ id: 'b1', x: 0.2, y: 0.2, w: 0.3, h: 0.2, start: 0, end: 20 });
  assert.equal(editor.hasUnsavedEdits(), true, 'adding a blur marks unsaved edits');
  assert.equal(editor.confirmDiscardUnsaved(), false, 'confirmDiscardUnsaved returns false when user cancels');
  assert.equal(confirmCalls, 1, 'leaving editor with unsaved edits must prompt confirmation');

  // Interactive move & resize on placed blur region
  const blurCanvas = getEl('blurOverlayCanvas');
  // Drag center of blur (0.35 * 800 = 280, 0.3 * 450 = 135) by (+40, +20)
  await blurCanvas.dispatchEvent({ type: 'mousedown', clientX: 280, clientY: 135 });
  await blurCanvas.dispatchEvent({ type: 'mousemove', clientX: 320, clientY: 155 });
  await blurCanvas.dispatchEvent({ type: 'mouseup', clientX: 320, clientY: 155 });
  assert.ok(editor.blurs[0].x > 0.2, 'dragging placed blur region must move its x position');

  // Hover timestamp tooltip on timelineTrack
  const track = getEl('timelineTrack');
  await track.dispatchEvent({ type: 'mousemove', clientX: 400, clientY: 10 });
  const tooltip = getEl('timelineHoverTooltip');
  assert.equal(tooltip.classList.contains('hidden'), false, 'hovering timeline must show timestamp tooltip');
  assert.match(tooltip.textContent, /10\.0s|00:10/, 'tooltip must show hovered timestamp');

  const appJs = readRenderer('app.js');
  assert.match(appJs, /pickImportFiles/, 'app.js must wire pickImportFiles');
  assert.match(appJs, /importFiles/, 'app.js must wire importFiles');
  assert.match(appJs, /syncLibraryFolder/, 'app.js must wire syncLibraryFolder');
});
