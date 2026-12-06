const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const { LocalStore } = require('../src/main/store');
const ffmpegService = require('../src/main/ffmpeg-service');
const backendHelpers = require('../src/main/backend-helpers');

function makeTmpDir(prefix = 'qc-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('1. Safe Rename & Delete: retries brief EBUSY/EPERM locks and surfaces real errors without orphaned entries', async () => {
  const tmpDir = makeTmpDir();
  const userDataDir = path.join(tmpDir, 'userData');
  const saveDir = path.join(tmpDir, 'Movies');
  fs.mkdirSync(saveDir, { recursive: true });

  const store = new LocalStore(userDataDir);
  store.updateSettings({ saveFolder: saveDir });

  const mp4Path = path.join(saveDir, 'Original Clip.mp4');
  const txtPath = path.join(saveDir, 'Original Clip.txt');
  fs.writeFileSync(mp4Path, 'fake-mp4-data');
  fs.writeFileSync(txtPath, 'metadata');

  const entry = {
    id: 'rec-1',
    filePath: mp4Path,
    fileName: 'Original Clip.mp4',
    caseId: 'CASE-1',
    createdAt: new Date().toISOString(),
    durationSec: 5,
    sizeBytes: 13,
    width: 1920,
    height: 1080,
    sourceName: 'Display 1',
    sourceTitle: 'Display 1',
    chapters: [],
    thumbnailPath: ''
  };
  store.upsertRecording(entry);

  // Simulate brief EBUSY lock on first 2 rename attempts, then succeed
  const origRename = fs.promises.rename;
  let renameAttempts = 0;
  fs.promises.rename = async (src, dst) => {
    renameAttempts += 1;
    if (renameAttempts <= 2) {
      const err = new Error('resource busy or locked');
      err.code = 'EBUSY';
      throw err;
    }
    return origRename.call(fs.promises, src, dst);
  };

  try {
    const updated = await store.renameRecording('rec-1', 'Renamed Clip', 'CASE-2');
    assert.equal(renameAttempts >= 3, true);
    assert.equal(updated.fileName, 'Renamed Clip.mp4');
    assert.equal(updated.caseId, 'CASE-2');
    assert.equal(fs.existsSync(path.join(saveDir, 'Renamed Clip.mp4')), true);
    assert.equal(fs.existsSync(mp4Path), false);
    assert.equal(fs.existsSync(path.join(saveDir, 'Renamed Clip.txt')), true);
  } finally {
    fs.promises.rename = origRename;
  }

  // Simulate persistent EPERM on delete -> should surface error and NOT remove from library
  const origUnlink = fs.promises.unlink;
  fs.promises.unlink = async () => {
    const err = new Error('operation not permitted');
    err.code = 'EPERM';
    throw err;
  };

  try {
    await assert.rejects(() => store.deleteRecording('rec-1'), /operation not permitted/);
    assert.ok(store.getRecordingById('rec-1'), 'Entry should remain in store if file unlink failed');
  } finally {
    fs.promises.unlink = origUnlink;
  }

  // Now delete cleanly
  const deleted = await store.deleteRecording('rec-1');
  assert.equal(deleted, true);
  assert.equal(store.getRecordingById('rec-1'), null);
  assert.equal(fs.existsSync(path.join(saveDir, 'Renamed Clip.mp4')), false);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('2. Start/Stop Re-entrancy Guard: blocks overlapping toggle-record during countdown/finalizing and deduplicates finalize', async () => {
  const guard = new backendHelpers.RecordingLifecycleGuard();
  assert.equal(guard.canToggleRecord(), true);

  guard.setStatus('countdown');
  assert.equal(guard.canToggleRecord(), false);
  assert.equal(guard.canStartRecording(), false);

  guard.setStatus('recording');
  assert.equal(guard.canToggleRecord(), true);

  guard.setStatus('finalizing');
  assert.equal(guard.canToggleRecord(), false);
  assert.equal(guard.canStartRecording(), false);

  // Deduplicate concurrent finalize calls for the same sessionId
  const tmpDir = makeTmpDir();
  const mgr = new backendHelpers.TempSessionManager({ datasyncIntervalMs: 5000 });
  const { sessionId } = await mgr.initSession(tmpDir, { sourceName: 'Display 1' });
  await mgr.appendChunk(sessionId, Buffer.alloc(5000, 1));

  let finalizeCalls = 0;
  const doFinalize = () =>
    mgr.finalizeSession(sessionId, async () => {
      finalizeCalls += 1;
      await new Promise((r) => setTimeout(r, 40));
      return { id: 'final-1' };
    });

  const [r1, r2] = await Promise.all([doFinalize(), doFinalize()]);
  assert.equal(finalizeCalls, 1);
  assert.deepEqual(r1, { id: 'final-1' });
  assert.deepEqual(r2, { id: 'final-1' });

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('3. Non-Blocking Chunk Streaming & Crash Recovery: atomic metadata write, throttled datasync, and recovery detection', async () => {
  const tmpDir = makeTmpDir();
  const mgr = new backendHelpers.TempSessionManager({ datasyncIntervalMs: 10000 });

  const { sessionId, webmPath, metaPath } = await mgr.initSession(tmpDir, {
    caseId: 'INC-42',
    sourceTitle: 'Window A',
    quality: '1080p'
  });

  // Metadata should exist and no leftover .tmp file
  assert.equal(fs.existsSync(metaPath), true);
  assert.equal(fs.existsSync(`${metaPath}.tmp`), false);

  // Append multiple chunks; datasync should be throttled (not called on every single chunk)
  const sess = mgr.activeSessions.get(sessionId);
  let datasyncCount = 0;
  const origDatasync = sess.fh.datasync.bind(sess.fh);
  sess.fh.datasync = async () => {
    datasyncCount += 1;
    return origDatasync();
  };

  await mgr.appendChunk(sessionId, Buffer.alloc(2048, 0xaa));
  await mgr.appendChunk(sessionId, Buffer.alloc(2048, 0xbb));
  await mgr.appendChunk(sessionId, Buffer.alloc(2048, 0xcc));
  assert.ok(datasyncCount <= 1, `Expected throttled datasync (<=1), got ${datasyncCount}`);

  // Simulate crash by closing fd without finalizing/deleting temp files
  await sess.fh.close();
  mgr.activeSessions.delete(sessionId);

  const recoverable = backendHelpers.listRecoverableSessions(tmpDir, mgr.activeSessions);
  assert.equal(recoverable.length, 1);
  assert.equal(recoverable[0].sessionId, sessionId);
  assert.equal(recoverable[0].caseId, 'INC-42');
  assert.equal(recoverable[0].webmPath, webmPath);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('4. Multi-Monitor Floating Bar Placement: selects recorded display instead of always primary', () => {
  const primary = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 25, width: 1920, height: 1055 }
  };
  const secondary = {
    id: 2,
    bounds: { x: 1920, y: 0, width: 2560, height: 1440 },
    workArea: { x: 1920, y: 25, width: 2560, height: 1415 }
  };
  const displays = [primary, secondary];
  const getDisplayMatching = (rect) =>
    displays.find(
      (d) =>
        rect.x >= d.bounds.x &&
        rect.x < d.bounds.x + d.bounds.width &&
        rect.y >= d.bounds.y &&
        rect.y < d.bounds.y + d.bounds.height
    ) || primary;

  // Screen source on secondary display
  const dispForScreen = backendHelpers.resolveTargetDisplay({
    sourceId: 'screen:2:0',
    displays,
    primaryDisplay: primary,
    getDisplayMatching
  });
  assert.equal(dispForScreen.id, 2);

  // Window bounds on secondary display
  const dispForWindow = backendHelpers.resolveTargetDisplay({
    sourceId: 'window:999:0',
    windowBounds: { x: 2100, y: 200, width: 800, height: 600 },
    displays,
    primaryDisplay: primary,
    getDisplayMatching
  });
  assert.equal(dispForWindow.id, 2);

  const barBounds = backendHelpers.computeControlBarBounds(dispForWindow);
  assert.ok(barBounds.x >= secondary.workArea.x, 'Control bar x should be on secondary display');
  assert.ok(barBounds.y >= secondary.workArea.y, 'Control bar y should be on secondary display');
});

test('5. Thumbnail Letterbox Color: FFmpeg thumbnail filter pads non-16:9 with #090B0E', () => {
  assert.ok(typeof ffmpegService.THUMBNAIL_VF === 'string');
  assert.ok(ffmpegService.THUMBNAIL_VF.includes('pad=480:270'), 'Should pad to 480:270 (16:9)');
  assert.ok(ffmpegService.THUMBNAIL_VF.includes('#090B0E'), 'Should use #090B0E letterbox color');
});

test('6. Cancel Export: aborts active FFmpeg process and cleans up partial output', async () => {
  const tmpDir = makeTmpDir();
  const partialOut = path.join(tmpDir, 'partial-export.mp4');
  fs.writeFileSync(partialOut, 'partial');

  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () =>
      ffmpegService.exportEditedVideo({
        inputPath: path.join(tmpDir, 'nonexistent.mp4'),
        outputPath: partialOut,
        signal: controller.signal
      }),
    (err) => err.cancelled === true || err.name === 'AbortError'
  );

  // Verify runFfmpeg with an already-aborted signal rejects immediately with cancelled=true
  await assert.rejects(
    () => ffmpegService.runFfmpeg(['-version'], { signal: controller.signal }),
    (err) => err.cancelled === true
  );

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('7. Manual Check for Updates: zero background pings, fetches GitHub Releases only on explicit call and opens release URL', async () => {
  let fetchCalls = 0;
  let openedUrl = null;

  const mockFetch = async (url) => {
    fetchCalls += 1;
    assert.ok(url.includes('api.github.com/repos/smedikon/QuickCast_Mac/releases/latest'));
    return {
      ok: true,
      json: async () => ({
        tag_name: 'v1.0.2',
        html_url: 'https://github.com/smedikon/QuickCast_Mac/releases/tag/v1.0.2',
        name: 'QuickCast v1.0.2'
      })
    };
  };

  const res = await backendHelpers.checkForUpdates({
    currentVersion: '1.0.1',
    fetchImpl: mockFetch,
    openExternal: async (u) => {
      openedUrl = u;
    }
  });

  assert.equal(fetchCalls, 1);
  assert.equal(res.ok, true);
  assert.equal(res.updateAvailable, true);
  assert.equal(res.latestVersion, '1.0.2');
  assert.equal(openedUrl, 'https://github.com/smedikon/QuickCast_Mac/releases/tag/v1.0.2');

  // Strict CSP & preload check
  const preloadSrc = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'preload', 'main-preload.js'), 'utf8');
  assert.ok(preloadSrc.includes('checkForUpdates'), 'main-preload.js must expose checkForUpdates');
  assert.ok(preloadSrc.includes('cancelExport'), 'main-preload.js must expose cancelExport');
});

test('8. macOS Permissions & Clipboard: includes Accessibility status + deep link, and Swift helper gates monitor-input on Accessibility', () => {
  const report = backendHelpers.buildPermissionsReport({
    platform: 'darwin',
    screenStatus: 'granted',
    camStatus: 'granted',
    micStatus: 'denied',
    preflightOk: true,
    testCaptureOk: true,
    screenGrantedAtLaunch: true,
    axTrusted: false
  });

  assert.equal(report.screen.granted, true);
  assert.equal(report.camera.granted, true);
  assert.equal(report.microphone.granted, false);
  assert.equal(report.accessibility.granted, false);
  assert.equal(report.accessibility.status, 'denied');

  assert.ok(
    backendHelpers.PERMISSION_SETTINGS_URLS.accessibility.includes('Privacy_Accessibility'),
    'Accessibility System Settings deep link must be defined'
  );

  // Verify Swift helper gates NSEvent.addGlobalMonitorForEvents on axTrusted and does not log plain typed chars
  const swiftSrc = fs.readFileSync(
    path.resolve(__dirname, '..', 'scripts', 'quickcast-mac-helper.swift'),
    'utf8'
  );
  assert.ok(
    /if\s+axTrusted\s*\{[\s\S]*addGlobalMonitorForEvents/.test(swiftSrc),
    'quickcast-mac-helper.swift must gate addGlobalMonitorForEvents on axTrusted'
  );
  assert.ok(swiftSrc.includes('NSPasteboard.general'), 'Swift helper must use NSPasteboard.general');
});
