const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const { LocalStore, DEFAULT_HOTKEYS } = require('../src/main/store');
const ffmpegService = require('../src/main/ffmpeg-service');
const backendHelpers = require('../src/main/backend-helpers');

function makeTmpDir(prefix = 'qc-v110-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createSampleMp4(outPath, { durationSec = 0.6, withTone = true } = {}) {
  const ffmpeg = ffmpegService.resolveFfmpegPath();
  const audioInput = withTone
    ? ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${durationSec}`]
    : ['-f', 'lavfi', '-i', `anullsrc=channel_layout=stereo:sample_rate=48000`];

  execFileSync(
    ffmpeg,
    [
      '-y',
      '-hide_banner',
      '-f',
      'lavfi',
      '-i',
      `color=c=blue:s=320x180:r=30:d=${durationSec}`,
      ...audioInput,
      '-t',
      String(durationSec),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      outPath
    ],
    { stdio: 'pipe' }
  );
}

test('1. Store defaults & settings: hotkeys, fps (30|60), encoderMode (auto|cpu), and package.json version 1.1.0', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.match(pkg.version, /^1\.1\./);

  const tmpDir = makeTmpDir();
  const store = new LocalStore(path.join(tmpDir, 'userData'));
  const settings = store.getSettings();

  assert.equal(settings.fps, 30);
  assert.equal(settings.encoderMode, 'auto');
  assert.deepEqual(settings.hotkeys, DEFAULT_HOTKEYS);
  assert.equal(typeof settings.hotkeys.startStop, 'string');
  assert.equal(typeof settings.hotkeys.pauseResume, 'string');
  assert.equal(typeof settings.hotkeys.chapterMarker, 'string');

  const updated = store.updateSettings({
    fps: 60,
    encoderMode: 'cpu',
    hotkeys: { ...settings.hotkeys, startStop: 'CommandOrControl+Shift+1' }
  });
  assert.equal(updated.fps, 60);
  assert.equal(updated.encoderMode, 'cpu');
  assert.equal(updated.hotkeys.startStop, 'CommandOrControl+Shift+1');
  assert.equal(updated.hotkeys.pauseResume, DEFAULT_HOTKEYS.pauseResume);

  const reloaded = new LocalStore(path.join(tmpDir, 'userData'));
  assert.equal(reloaded.getSettings().fps, 60);
  assert.equal(reloaded.getSettings().encoderMode, 'cpu');
  assert.equal(reloaded.getSettings().hotkeys.startStop, 'CommandOrControl+Shift+1');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('2. Hotkey registration helper: registers shortcuts and surfaces conflicts cleanly', () => {
  const registered = new Map();
  let unregisteredCount = 0;
  const mockRegistry = {
    unregisterAll() {
      unregisteredCount += 1;
      registered.clear();
    },
    register(accel, cb) {
      if (accel === 'CommandOrControl+Shift+C') return false; // simulate OS conflict
      registered.set(accel, cb);
      return true;
    }
  };

  const okRes = backendHelpers.registerHotkeysWithRegistry(
    {
      startStop: 'CommandOrControl+Shift+R',
      pauseResume: 'CommandOrControl+Shift+P',
      chapterMarker: 'CommandOrControl+Shift+M'
    },
    mockRegistry,
    () => {}
  );
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.conflicts, []);
  assert.equal(unregisteredCount, 1);
  assert.equal(registered.size, 3);

  const conflictRes = backendHelpers.registerHotkeysWithRegistry(
    {
      startStop: 'CommandOrControl+Shift+C',
      pauseResume: 'CommandOrControl+Shift+P',
      chapterMarker: 'CommandOrControl+Shift+M'
    },
    mockRegistry,
    () => {}
  );
  assert.equal(conflictRes.ok, false);
  assert.deepEqual(conflictRes.conflicts, ['startStop']);
  assert.match(conflictRes.error, /CommandOrControl\+Shift\+C/);
});

test('3. Region display resolution & annotator bounds calculation', () => {
  const displays = [
    { id: 1, bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: { x: 0, y: 25, width: 1440, height: 875 }, scaleFactor: 2 },
    { id: 2, bounds: { x: 1440, y: 0, width: 1920, height: 1080 }, workArea: { x: 1440, y: 25, width: 1920, height: 1055 }, scaleFactor: 1 }
  ];

  const disp = backendHelpers.resolveTargetDisplay({
    sourceType: 'region',
    displayId: '2',
    region: { x: 1500, y: 100, width: 640, height: 360, displayId: '2', scaleFactor: 1 },
    displays,
    primaryDisplay: displays[0],
    getDisplayMatching: (rect) => displays.find((d) => rect.x >= d.bounds.x && rect.x < d.bounds.x + d.bounds.width) || displays[0]
  });
  assert.equal(disp.id, 2);

  const regionBounds = backendHelpers.computeAnnotatorBounds({
    sourceType: 'region',
    region: { x: 1500.4, y: 100.6, width: 640.2, height: 360.8 },
    displayObj: disp
  });
  assert.deepEqual(regionBounds, { x: 1500, y: 101, width: 640, height: 361 });

  const fullBounds = backendHelpers.computeAnnotatorBounds({
    sourceType: 'screen',
    region: null,
    displayObj: disp
  });
  assert.deepEqual(fullBounds, { x: 1440, y: 0, width: 1920, height: 1080 });
});

test('4. FFmpeg 60fps & encoderMode args: respects fps (30|60) and encoderMode (auto|cpu)', () => {
  const vt60 = ffmpegService.getStandardH264Args(1080, true, 60);
  assert.equal(vt60.includes('h264_videotoolbox'), true);
  assert.equal(vt60[vt60.indexOf('-r') + 1], '60');

  const cpu60 = ffmpegService.getStandardH264Args(1080, false, 60);
  assert.equal(cpu60.includes('libx264'), true);
  assert.equal(cpu60[cpu60.indexOf('-r') + 1], '60');

  const cpu30 = ffmpegService.getStandardH264Args(720, false, 30);
  assert.equal(cpu30.includes('libx264'), true);
  assert.equal(cpu30[cpu30.indexOf('-r') + 1], '30');
});

test('5. Waveform extraction: returns normalized [0..1] peaks for audio and zeros for silence', async () => {
  const tmpDir = makeTmpDir();
  const toneMp4 = path.join(tmpDir, 'tone.mp4');
  const silentMp4 = path.join(tmpDir, 'silent.mp4');
  createSampleMp4(toneMp4, { durationSec: 0.6, withTone: true });
  createSampleMp4(silentMp4, { durationSec: 0.6, withTone: false });

  const tonePeaks = await ffmpegService.getWaveform(toneMp4, 24);
  assert.equal(Array.isArray(tonePeaks), true);
  assert.equal(tonePeaks.length, 24);
  for (const v of tonePeaks) {
    assert.equal(typeof v, 'number');
    assert.equal(v >= 0 && v <= 1, true);
  }
  assert.equal(tonePeaks.some((v) => v > 0.1), true);

  const silentPeaks = await ffmpegService.getWaveform(silentMp4, 24);
  assert.equal(silentPeaks.length, 24);
  assert.equal(silentPeaks.every((v) => v === 0), true);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('6. Save Folder Auto-Sync & Import MP4: discovers existing MP4s without duplicates and imports external MP4s', async () => {
  const tmpDir = makeTmpDir();
  const userDataDir = path.join(tmpDir, 'userData');
  const saveDir = path.join(tmpDir, 'SaveFolder');
  const thumbDir = path.join(tmpDir, 'Thumbs');
  const extDir = path.join(tmpDir, 'External');
  fs.mkdirSync(saveDir, { recursive: true });
  fs.mkdirSync(thumbDir, { recursive: true });
  fs.mkdirSync(extDir, { recursive: true });

  const store = new LocalStore(userDataDir);
  store.updateSettings({ saveFolder: saveDir });

  // Place an existing MP4 directly in Save Folder
  const existingMp4 = path.join(saveDir, 'Existing Demo.mp4');
  createSampleMp4(existingMp4, { durationSec: 0.5, withTone: true });

  const synced1 = await backendHelpers.syncLibraryFolder({
    store,
    ffmpegService,
    thumbCacheDir: thumbDir
  });
  assert.equal(synced1.length, 1);
  assert.equal(synced1[0].fileName, 'Existing Demo.mp4');
  assert.equal(synced1[0].width, 320);
  assert.equal(synced1[0].height, 180);
  assert.ok(synced1[0].durationSec > 0);
  assert.equal(fs.existsSync(synced1[0].thumbnailPath), true);

  // Second sync must not duplicate
  const synced2 = await backendHelpers.syncLibraryFolder({
    store,
    ffmpegService,
    thumbCacheDir: thumbDir
  });
  assert.equal(synced2.length, 1);

  // Import external MP4 (including same-name collision test)
  const extMp4 = path.join(extDir, 'Existing Demo.mp4');
  createSampleMp4(extMp4, { durationSec: 0.5, withTone: false });

  const imported = await backendHelpers.importMp4Files({
    filePaths: [extMp4],
    store,
    ffmpegService,
    thumbCacheDir: thumbDir
  });
  assert.equal(imported.length, 1);
  assert.equal(imported[0].fileName, 'Existing Demo (2).mp4');
  assert.equal(fs.existsSync(imported[0].filePath), true);
  assert.equal(fs.existsSync(imported[0].thumbnailPath), true);
  assert.equal(store.listLibrary().length, 2);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
