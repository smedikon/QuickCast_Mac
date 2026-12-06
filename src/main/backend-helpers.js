const fs = require('fs');
const path = require('path');

const PERMISSION_SETTINGS_URLS = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  camera: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
};

class RecordingLifecycleGuard {
  constructor() {
    this.status = 'idle';
  }

  setStatus(status) {
    this.status = status;
  }

  getStatus() {
    return this.status;
  }

  canToggleRecord() {
    return this.status !== 'countdown' && this.status !== 'finalizing';
  }

  canStartRecording() {
    return this.status === 'idle';
  }
}

async function writeFileAtomic(filePath, content) {
  const tmpPath = `${filePath}.tmp`;
  await fs.promises.writeFile(tmpPath, content, 'utf8');
  await fs.promises.rename(tmpPath, filePath);
}

class TempSessionManager {
  constructor({ datasyncIntervalMs = 5000 } = {}) {
    this.datasyncIntervalMs = datasyncIntervalMs;
    this.activeSessions = new Map();
    this.inFlightFinalizations = new Map();
  }

  async initSession(tempDir, meta = {}) {
    fs.mkdirSync(tempDir, { recursive: true });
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
    await writeFileAtomic(metaPath, JSON.stringify(sessionMeta, null, 2));
    this.activeSessions.set(sessionId, {
      fh,
      webmPath,
      metaPath,
      meta: sessionMeta,
      lastDatasyncAt: Date.now(),
      writeQueue: Promise.resolve()
    });
    return { sessionId, webmPath, metaPath };
  }

  appendChunk(sessionId, chunkData) {
    const sess = this.activeSessions.get(sessionId);
    if (!sess) return Promise.resolve(false);
    const buf = Buffer.isBuffer(chunkData) ? chunkData : Buffer.from(chunkData);

    // Keep the queue chain alive even if an individual chunk write fails
    const job = sess.writeQueue.then(async () => {
      await sess.fh.write(buf, 0, buf.length, null);
      const now = Date.now();
      if (now - sess.lastDatasyncAt >= this.datasyncIntervalMs) {
        await sess.fh.datasync();
        sess.lastDatasyncAt = now;
      }
    });
    sess.writeQueue = job.catch(() => {});
    return job.then(() => true);
  }

  finalizeSession(sessionId, onFinalize) {
    if (this.inFlightFinalizations.has(sessionId)) {
      return this.inFlightFinalizations.get(sessionId);
    }

    const promise = (async () => {
      const sess = this.activeSessions.get(sessionId);
      if (!sess) {
        throw new Error('Recording temp session not found.');
      }
      try {
        await sess.writeQueue;
        await sess.fh.datasync();
      } catch {
        // ignore flush error before close
      }
      try {
        await sess.fh.close();
      } catch {
        // ignore close error
      }
      this.activeSessions.delete(sessionId);
      return onFinalize(sess);
    })();

    this.inFlightFinalizations.set(sessionId, promise);
    promise.finally(() => {
      this.inFlightFinalizations.delete(sessionId);
    });
    return promise;
  }

  async abortSession(sessionId) {
    const sess = this.activeSessions.get(sessionId);
    if (!sess) return false;
    try {
      await sess.writeQueue;
      await sess.fh.close();
    } catch {
      // ignore
    }
    this.activeSessions.delete(sessionId);
    try {
      if (fs.existsSync(sess.webmPath)) fs.unlinkSync(sess.webmPath);
      if (fs.existsSync(sess.metaPath)) fs.unlinkSync(sess.metaPath);
    } catch {
      // ignore
    }
    return true;
  }

  closeAll() {
    for (const [, sess] of this.activeSessions.entries()) {
      if (sess.fh) {
        sess.fh.close().catch(() => {});
      }
    }
  }
}

function listRecoverableSessions(tempDir, activeSessions = new Map()) {
  if (!tempDir || !fs.existsSync(tempDir)) return [];
  const files = fs.readdirSync(tempDir);
  const recoverable = [];
  for (const f of files) {
    if (!f.endsWith('.webm')) continue;
    const webmPath = path.join(tempDir, f);
    const sessionId = f.replace(/\.webm$/, '');
    if (activeSessions.has(sessionId)) continue;
    let st;
    try {
      st = fs.statSync(webmPath);
    } catch {
      continue;
    }
    if (st.size < 4096) continue;
    const metaPath = path.join(tempDir, `${sessionId}.json`);
    let meta = {};
    if (fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      } catch {
        // Corrupt/missing metadata still recovers from webm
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
}

function resolveTargetDisplay({
  sourceId = '',
  sourceType = '',
  displayId = '',
  displayBounds = null,
  windowBounds = null,
  region = null,
  displays = [],
  primaryDisplay = null,
  getDisplayMatching = null
}) {
  const regionRect =
    sourceType === 'region' && region && typeof region.x === 'number' && typeof region.y === 'number'
      ? region
      : null;
  const rect = windowBounds || regionRect || displayBounds;
  if (rect && typeof rect.x === 'number' && typeof rect.y === 'number' && typeof getDisplayMatching === 'function') {
    const matched = getDisplayMatching({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.max(1, Math.round(rect.width || 1)),
      height: Math.max(1, Math.round(rect.height || 1))
    });
    if (matched) return matched;
  }

  const resolvedDisplayId = displayId || (region && region.displayId ? String(region.displayId) : '');
  const targetId = resolvedDisplayId ? String(resolvedDisplayId) : sourceId.startsWith('screen:') ? sourceId.split(':')[1] : '';
  if (targetId && Array.isArray(displays)) {
    const byId = displays.find((d) => String(d.id) === targetId);
    if (byId) return byId;
  }

  return primaryDisplay || (Array.isArray(displays) ? displays[0] : null);
}

const CONTROL_BAR_WIDTH_COLLAPSED = 596;
const CONTROL_BAR_WIDTH_EXPANDED = 936;

function computeControlBarBounds(displayObj, width = CONTROL_BAR_WIDTH_COLLAPSED, height = 54) {
  const wa = displayObj && (displayObj.workArea || displayObj.bounds) ? displayObj.workArea || displayObj.bounds : { x: 0, y: 0, width: 1280, height: 800 };
  return {
    x: Math.round(wa.x + (wa.width - width) / 2),
    y: Math.round(wa.y + wa.height - height - 22),
    width,
    height
  };
}

function computeCountdownBounds(displayObj, size = 220) {
  const wa = displayObj && (displayObj.workArea || displayObj.bounds) ? displayObj.workArea || displayObj.bounds : { x: 0, y: 0, width: 1280, height: 800 };
  return {
    x: Math.round(wa.x + (wa.width - size) / 2),
    y: Math.round(wa.y + (wa.height - size) / 2),
    width: size,
    height: size
  };
}

function isNewerVersion(latest, current) {
  const parse = (v) =>
    String(v || '0')
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const a = parse(latest);
  const b = parse(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

async function checkForUpdates({
  currentVersion,
  fetchImpl = globalThis.fetch,
  openExternal = null,
  repo = 'smedikon/QuickCast_Mac',
  timeoutMs = 8000
} = {}) {
  const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(apiUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `QuickCast/${currentVersion || '1.0.0'}`
      },
      signal: controller.signal
    });
    if (!resp.ok) {
      return {
        ok: false,
        updateAvailable: false,
        currentVersion,
        error: `GitHub API returned ${resp.status}`
      };
    }
    const data = await resp.json();
    const latestVersion = String(data.tag_name || '').replace(/^v/i, '');
    const releaseUrl = typeof data.html_url === 'string' && data.html_url.startsWith('https://') ? data.html_url : '';
    const updateAvailable = Boolean(latestVersion) && isNewerVersion(latestVersion, currentVersion);
    if (updateAvailable && releaseUrl && typeof openExternal === 'function') {
      await openExternal(releaseUrl);
    }
    return {
      ok: true,
      updateAvailable,
      currentVersion,
      latestVersion,
      releaseName: data.name || '',
      releaseUrl
    };
  } catch (err) {
    return {
      ok: false,
      updateAvailable: false,
      currentVersion,
      error: err && err.name === 'AbortError' ? 'Update check timed out.' : err.message || 'Network error.'
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildPermissionsReport({
  platform,
  screenStatus,
  camStatus,
  micStatus,
  preflightOk,
  testCaptureOk,
  screenGrantedAtLaunch,
  axTrusted
}) {
  const systemReportsGranted = screenStatus === 'granted' || preflightOk === true;
  const screenNeedsRelaunch =
    platform === 'darwin' &&
    ((!screenGrantedAtLaunch && systemReportsGranted) || (systemReportsGranted && !testCaptureOk));

  const screenEffectiveGranted = testCaptureOk || (systemReportsGranted && !screenNeedsRelaunch);
  const resolvedScreenStatus = screenEffectiveGranted ? 'granted' : screenStatus;

  return {
    screen: {
      status: resolvedScreenStatus,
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
    },
    accessibility: {
      status: axTrusted ? 'granted' : 'denied',
      granted: Boolean(axTrusted)
    }
  };
}

function computeAnnotatorBounds({ sourceType = 'screen', region = null, displayObj = null } = {}) {
  if (
    sourceType === 'region' &&
    region &&
    typeof region.x === 'number' &&
    typeof region.y === 'number' &&
    region.width > 0 &&
    region.height > 0
  ) {
    return {
      x: Math.round(region.x),
      y: Math.round(region.y),
      width: Math.max(1, Math.round(region.width)),
      height: Math.max(1, Math.round(region.height))
    };
  }
  const b = displayObj && displayObj.bounds ? displayObj.bounds : { x: 0, y: 0, width: 1280, height: 800 };
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.max(1, Math.round(b.width)),
    height: Math.max(1, Math.round(b.height))
  };
}

const HOTKEY_ACTIONS = [
  ['startStop', 'toggle-record'],
  ['pauseResume', 'toggle-pause'],
  ['chapterMarker', 'add-marker'],
  ['toggleDraw', 'toggle-draw']
];

function registerHotkeysWithRegistry(hotkeys, registry, onAction) {
  registry.unregisterAll();
  const conflicts = [];
  const failedAccels = [];
  const normalized = {
    startStop: String((hotkeys && hotkeys.startStop) || '').trim(),
    pauseResume: String((hotkeys && hotkeys.pauseResume) || '').trim(),
    chapterMarker: String((hotkeys && hotkeys.chapterMarker) || '').trim(),
    toggleDraw: String((hotkeys && hotkeys.toggleDraw) || '').trim()
  };

  for (const [key, action] of HOTKEY_ACTIONS) {
    const accel = normalized[key];
    if (!accel) continue;
    let ok = false;
    try {
      ok = Boolean(registry.register(accel, () => onAction(action)));
    } catch {
      ok = false;
    }
    if (!ok) {
      conflicts.push(key);
      failedAccels.push(accel);
    }
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      hotkeys: normalized,
      conflicts,
      error: `Shortcut already in use or invalid: ${failedAccels.join(', ')}`
    };
  }
  return { ok: true, hotkeys: normalized, conflicts: [] };
}

async function registerMp4Entry({ filePath, store, ffmpegService, thumbCacheDir, sourceName = 'Imported' }) {
  const stat = fs.statSync(filePath);
  const probe = await ffmpegService.probeMedia(filePath).catch(() => ({
    durationSec: 0,
    width: 0,
    height: 0
  }));
  const id = `qc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  fs.mkdirSync(thumbCacheDir, { recursive: true });
  const thumbPath = path.join(thumbCacheDir, `${id}.jpg`);
  await ffmpegService.generateThumbnail(filePath, thumbPath).catch(() => null);

  const entry = {
    id,
    filePath,
    fileName: path.basename(filePath),
    caseId: '',
    createdAt: (stat.birthtime && stat.birthtime.getTime() > 0 ? stat.birthtime : stat.mtime).toISOString(),
    durationSec: probe.durationSec || 0,
    sizeBytes: stat.size,
    width: probe.width || 0,
    height: probe.height || 0,
    sourceName,
    sourceTitle: path.basename(filePath, path.extname(filePath)),
    chapters: [],
    thumbnailPath: fs.existsSync(thumbPath) ? thumbPath : ''
  };
  store.upsertRecording(entry);
  return entry;
}

async function syncLibraryFolder({ store, ffmpegService, thumbCacheDir }) {
  const saveFolder = store.getSettings().saveFolder;
  if (!saveFolder || !fs.existsSync(saveFolder)) {
    return store.listLibrary();
  }
  const existing = store.listLibrary();
  const knownPaths = new Set(existing.map((item) => path.resolve(item.filePath)));

  const files = fs.readdirSync(saveFolder);
  for (const name of files) {
    if (!/\.mp4$/i.test(name)) continue;
    const fullPath = path.resolve(path.join(saveFolder, name));
    if (knownPaths.has(fullPath)) continue;
    try {
      const st = fs.statSync(fullPath);
      if (!st.isFile() || st.size === 0) continue;
      await registerMp4Entry({
        filePath: fullPath,
        store,
        ffmpegService,
        thumbCacheDir,
        sourceName: 'Save Folder'
      });
      knownPaths.add(fullPath);
    } catch {
      // Skip unreadable or incomplete files
    }
  }
  return store.listLibrary();
}

async function importMp4Files({ filePaths = [], store, ffmpegService, thumbCacheDir }) {
  const saveFolder = store.getSettings().saveFolder;
  fs.mkdirSync(saveFolder, { recursive: true });
  const imported = [];
  for (const rawPath of filePaths) {
    if (!rawPath || !/\.mp4$/i.test(rawPath) || !fs.existsSync(rawPath)) continue;
    const srcPath = path.resolve(rawPath);
    const baseName = path.basename(srcPath, path.extname(srcPath));
    const destPath =
      path.dirname(srcPath) === path.resolve(saveFolder)
        ? srcPath
        : store.uniqueFilePath(saveFolder, baseName, '.mp4');

    if (destPath !== srcPath) {
      await fs.promises.copyFile(srcPath, destPath);
    }
    const existing = store.listLibrary().find((i) => path.resolve(i.filePath) === path.resolve(destPath));
    if (existing) {
      imported.push(existing);
      continue;
    }
    const entry = await registerMp4Entry({
      filePath: destPath,
      store,
      ffmpegService,
      thumbCacheDir,
      sourceName: 'Imported'
    });
    imported.push(entry);
  }
  return imported;
}

module.exports = {
  PERMISSION_SETTINGS_URLS,
  RecordingLifecycleGuard,
  TempSessionManager,
  writeFileAtomic,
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
  isNewerVersion,
  checkForUpdates,
  buildPermissionsReport
};
