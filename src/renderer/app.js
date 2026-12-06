(function () {
  const api = window.quickcast;

  let state = {
    settings: null,
    permissions: null,
    presets: [],
    library: [],
    sources: [],
    displays: [],
    lastSavedEntry: null,
    micMuted: false,
    bubblePreviewActive: false,
    systemAudioInfo: { nativeLoopbackSupported: false, virtualDevices: [] }
  };

  let micMeterCtx = null;
  let micMeterStream = null;
  let micMeterRaf = null;
  let toastTimer = null;
  let startStopInFlight = false;
  let stopInFlight = false;

  function showToast(msg, ms = 3400) {
    const bar = document.getElementById('toastBar');
    bar.textContent = msg;
    bar.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => bar.classList.add('hidden'), ms);
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function formatSize(bytes) {
    if (!bytes) return '0 MB';
    const mb = bytes / (1024 * 1024);
    if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${mb.toFixed(1)} MB`;
  }

  const recorder = new RecorderEngine(api);
  const editor = new QuickCastEditor(api, showToast, () => refreshLibrary());

  // Navigation
  function showView(viewName) {
    const home = document.getElementById('homeView');
    const ed = document.getElementById('editorView');
    const navHome = document.getElementById('navHomeBtn');
    const navEd = document.getElementById('navEditorBtn');

    if (viewName === 'editor') {
      home.classList.add('hidden');
      ed.classList.remove('hidden');
      navHome.classList.remove('active');
      navEd.classList.remove('hidden');
      navEd.classList.add('active');
    } else {
      editor.pause();
      ed.classList.add('hidden');
      home.classList.remove('hidden');
      navEd.classList.remove('active');
      navHome.classList.add('active');
    }
  }

  function openInEditor(entry) {
    showView('editor');
    editor.loadRecording(entry);
  }

  // Permissions rendering
  function renderPermissions(perms) {
    state.permissions = perms;
    const setBadge = (id, granted) => {
      const el = document.getElementById(id);
      el.textContent = granted ? 'Granted' : 'Not Granted';
      el.className = `perm-badge ${granted ? 'granted' : 'missing'}`;
    };
    setBadge('permScreenBadge', perms.screen.granted);
    setBadge('permCameraBadge', perms.camera.granted);
    setBadge('permMicBadge', perms.microphone.granted);

    const relaunchBanner = document.getElementById('relaunchBanner');
    relaunchBanner.classList.toggle('hidden', !perms.screen.needsRelaunch);

    const warnBanner = document.getElementById('permWarningBanner');
    const missing = [];
    if (!perms.screen.granted) missing.push('Screen Recording (required to capture displays/windows)');
    if (!perms.camera.granted) missing.push('Camera (screen-only recording still works)');
    if (!perms.microphone.granted) missing.push('Microphone (recording will have no voice narration)');

    if (missing.length > 0) {
      document.getElementById('permWarningText').textContent =
        `Missing macOS permission(s): ${missing.join('; ')}`;
      warnBanner.classList.remove('hidden');
    } else {
      warnBanner.classList.add('hidden');
    }
  }

  async function refreshPermissions() {
    const perms = await api.getPermissionsStatus();
    renderPermissions(perms);
    return perms;
  }

  // Device enumeration & Mic meter
  async function populateMediaDevices() {
    let devices = [];
    try {
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch {
      devices = [];
    }

    const mics = devices.filter((d) => d.kind === 'audioinput');
    const cams = devices.filter((d) => d.kind === 'videoinput');
    const virtuals = mics.filter((d) => /blackhole|soundflower|loopback|existential/i.test(d.label || ''));
    state.systemAudioInfo = {
      ...(await api.checkSystemAudioSupport()),
      virtualDevices: virtuals
    };

    const micSel = document.getElementById('micSelect');
    micSel.innerHTML = '';
    if (mics.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No microphone detected (screen-only)';
      micSel.appendChild(opt);
    } else {
      mics.forEach((m, i) => {
        const opt = document.createElement('option');
        opt.value = m.deviceId;
        opt.textContent = m.label || `Microphone ${i + 1}`;
        micSel.appendChild(opt);
      });
      if (state.settings.lastUsed.micDeviceId && mics.some((m) => m.deviceId === state.settings.lastUsed.micDeviceId)) {
        micSel.value = state.settings.lastUsed.micDeviceId;
      }
    }

    const camSel = document.getElementById('cameraSelect');
    camSel.innerHTML = '';
    if (cams.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No camera detected';
      camSel.appendChild(opt);
      document.getElementById('cameraToggle').checked = false;
    } else {
      cams.forEach((c, i) => {
        const opt = document.createElement('option');
        opt.value = c.deviceId;
        opt.textContent = c.label || `Camera ${i + 1}`;
        camSel.appendChild(opt);
      });
      if (state.settings.lastUsed.cameraDeviceId && cams.some((c) => c.deviceId === state.settings.lastUsed.cameraDeviceId)) {
        camSel.value = state.settings.lastUsed.cameraDeviceId;
      }
    }

    updateSystemAudioHints();
    startMicMeter();
  }

  function updateSystemAudioHints() {
    const hintEl = document.getElementById('sysAudioHint');
    const setNoteEl = document.getElementById('setComputerAudioNote');
    const info = state.systemAudioInfo;

    let text = '';
    if (info.nativeLoopbackSupported) {
      text = 'Uses native macOS system audio capture (or BlackHole if installed).';
    } else if (info.virtualDevices && info.virtualDevices.length > 0) {
      text = `Detected virtual driver: ${info.virtualDevices[0].label}`;
    } else {
      text = 'Native loopback requires macOS 14.2+; install free BlackHole 2ch for older macOS.';
    }
    hintEl.textContent = text;
    if (setNoteEl) setNoteEl.textContent = text;
  }

  async function startMicMeter() {
    stopMicMeter();
    const fill = document.getElementById('micMeterFill');
    const micId = document.getElementById('micSelect').value;
    if (state.micMuted || !state.settings.lastUsed.micEnabled) {
      fill.style.width = '0%';
      return;
    }
    if (!state.permissions || !state.permissions.microphone.granted) {
      fill.style.width = '0%';
      return;
    }

    try {
      micMeterStream = await navigator.mediaDevices.getUserMedia({
        audio: micId ? { deviceId: { exact: micId } } : true,
        video: false
      });
      micMeterCtx = new AudioContext();
      const src = micMeterCtx.createMediaStreamSource(micMeterStream);
      const analyser = micMeterCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!micMeterCtx) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        const pct = Math.min(100, Math.round(rms * 340));
        fill.style.width = `${pct}%`;
        micMeterRaf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      fill.style.width = '0%';
    }
  }

  function stopMicMeter() {
    if (micMeterRaf) {
      cancelAnimationFrame(micMeterRaf);
      micMeterRaf = null;
    }
    if (micMeterStream) {
      micMeterStream.getTracks().forEach((t) => t.stop());
      micMeterStream = null;
    }
    if (micMeterCtx) {
      micMeterCtx.close().catch(() => {});
      micMeterCtx = null;
    }
  }

  // Sources picker
  async function refreshSources() {
    const mode = state.settings.lastUsed.captureMode || 'screen';
    const types = mode === 'window' ? ['window'] : ['screen'];
    try {
      state.displays = await api.getDisplays();
      state.sources = await api.getDesktopSources({ types });
    } catch {
      state.sources = [];
    }

    const grid = document.getElementById('sourcesGrid');
    const label = document.getElementById('sourcePickerLabel');
    label.textContent =
      mode === 'window'
        ? 'Select application window'
        : state.displays.length > 1
          ? `Select display (${state.displays.length} monitors detected)`
          : 'Display to record (main display by default)';

    grid.innerHTML = '';
    if (state.sources.length === 0) {
      grid.innerHTML =
        '<div class="info-banner" style="grid-column:1/-1;">No capture sources available yet. Check Screen Recording permission in Permissions.</div>';
      return;
    }

    let selectedId = state.settings.lastUsed.sourceId;
    if (!selectedId || !state.sources.some((s) => s.id === selectedId)) {
      selectedId = state.sources[0].id;
      await api.updateSettings({
        lastUsed: {
          sourceId: selectedId,
          sourceName: state.sources[0].name
        }
      });
      state.settings.lastUsed.sourceId = selectedId;
      state.settings.lastUsed.sourceName = state.sources[0].name;
    }

    state.sources.forEach((src) => {
      const btn = document.createElement('button');
      btn.className = `source-card ${src.id === selectedId ? 'selected' : ''}`;
      btn.innerHTML = `
        <img class="source-thumb" src="${src.thumbnailDataUrl || ''}" alt="">
        <div class="source-name" title="${escapeHtml(src.name)}">${escapeHtml(src.name)}</div>
      `;
      btn.addEventListener('click', async () => {
        state.settings = await api.updateSettings({
          lastUsed: { sourceId: src.id, sourceName: src.name }
        });
        refreshSources();
        updateSummaryText();
      });
      grid.appendChild(btn);
    });
    updateSummaryText();
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateSummaryText() {
    const lu = state.settings.lastUsed;
    const modeLabel = lu.captureMode === 'window' ? 'Window' : 'Full screen';
    const camLabel = lu.cameraEnabled ? `Cam (${state.settings.bubbleSize})` : 'No cam';
    const micLabel = state.micMuted ? 'Mic muted' : lu.micEnabled ? 'Mic on' : 'Mic off';
    const parts = [modeLabel, lu.quality, camLabel, micLabel];
    if (lu.computerAudio) parts.push('Computer audio');
    const el = document.getElementById('activeSummaryText');
    el.innerHTML = parts.map((p) => `<span class="summary-chip">${escapeHtml(p)}</span>`).join('');
  }

  function syncHomeControlsFromSettings() {
    const s = state.settings;
    const lu = s.lastUsed;

    document.getElementById('caseIdInput').value = lu.caseId || '';

    document.querySelectorAll('#captureModeSeg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === lu.captureMode);
    });
    document.querySelectorAll('#qualitySeg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.quality === lu.quality);
    });
    document.querySelectorAll('#bubbleSizeSeg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.size === s.bubbleSize);
    });

    document.getElementById('cameraToggle').checked = Boolean(lu.cameraEnabled);
    document.getElementById('bubbleCornerSelect').value = s.bubbleCorner || 'bottom-right';
    document.getElementById('bubbleMirrorBtn').textContent = `Mirror: ${s.bubbleMirrored ? 'On' : 'Off'}`;
    document.getElementById('computerAudioToggle').checked = Boolean(lu.computerAudio);
    document.getElementById('countdownToggle').checked = Boolean(lu.countdown);
    document.getElementById('clickRingToggle').checked = Boolean(lu.clickHighlight);
    document.getElementById('keystrokeToggle').checked = Boolean(lu.keystrokeOverlay);
    document.getElementById('emptySaveFolder').textContent = s.saveFolder;
    updateSummaryText();
  }

  function renderPresets() {
    const grid = document.getElementById('presetsGrid');
    grid.innerHTML = '';
    const activeId = state.settings.lastUsed.presetId;

    state.presets.forEach((p) => {
      const card = document.createElement('div');
      card.className = `preset-card ${p.id === activeId ? 'active' : ''}`;
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.innerHTML = `
        <div class="preset-head">
          <div class="preset-title">${escapeHtml(p.name)}</div>
        </div>
        <div class="preset-desc">${escapeHtml(p.description)}</div>
      `;
      if (!p.builtin) {
        const del = document.createElement('button');
        del.className = 'preset-delete btn-sm btn-icon btn-quiet';
        del.setAttribute('aria-label', `Delete custom preset ${p.name}`);
        del.title = 'Delete custom preset';
        del.innerHTML = `<svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>`;
        del.addEventListener('click', async (e) => {
          e.stopPropagation();
          state.presets = await api.deleteCustomPreset(p.id);
          renderPresets();
        });
        card.appendChild(del);
      }

      const activatePreset = async () => {
        const ps = { ...p.settings };
        // Bug report preset turns computer audio on where available
        if (p.id === 'bug-report' && !state.systemAudioInfo.nativeLoopbackSupported && state.systemAudioInfo.virtualDevices.length === 0) {
          ps.computerAudio = false;
          showToast('Bug report preset applied (computer audio unavailable on this macOS setup; mic enabled).');
        }
        state.settings = await api.updateSettings({
          lastUsed: {
            presetId: p.id,
            ...ps,
            sourceId: '' // allow source picker to select appropriate display/window for the mode
          }
        });
        syncHomeControlsFromSettings();
        renderPresets();
        await refreshSources();
      };
      card.addEventListener('click', activatePreset);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activatePreset();
        }
      });

      grid.appendChild(card);
    });
  }

  async function refreshLibrary() {
    state.library = await api.listLibrary();
    renderLibrary();
  }

  function renderLibrary() {
    const q = (document.getElementById('librarySearchInput').value || '').trim().toLowerCase();
    const filtered = state.library.filter((item) => {
      if (!q) return true;
      return (
        (item.fileName || '').toLowerCase().includes(q) ||
        (item.caseId || '').toLowerCase().includes(q) ||
        (item.sourceTitle || '').toLowerCase().includes(q)
      );
    });

    const grid = document.getElementById('libraryGrid');
    const empty = document.getElementById('libraryEmpty');
    const searchEmpty = document.getElementById('librarySearchEmpty');
    grid.innerHTML = '';

    if (filtered.length === 0) {
      if (q && state.library.length > 0) {
        empty.classList.add('hidden');
        searchEmpty.classList.remove('hidden');
      } else {
        searchEmpty.classList.add('hidden');
        empty.classList.remove('hidden');
      }
      return;
    }
    empty.classList.add('hidden');
    searchEmpty.classList.add('hidden');

    filtered.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'lib-card';

      const thumbUrl = item.thumbnailPath ? `file://${encodeURI(item.thumbnailPath)}` : '';
      const dateStr = new Date(item.createdAt).toLocaleString();

      card.innerHTML = `
        <button class="lib-thumb-wrap" type="button" aria-label="Open ${escapeHtml(item.fileName)} in Editor">
          ${thumbUrl ? `<img src="${thumbUrl}" alt="${escapeHtml(item.fileName)}">` : ''}
          <span class="lib-duration-badge">${formatDuration(item.durationSec)}</span>
        </button>
        <div class="lib-body">
          <div class="lib-title">${escapeHtml(item.fileName)}</div>
          ${item.caseId ? `<div><span class="case-pill">Case ${escapeHtml(item.caseId)}</span></div>` : ''}
          <div class="lib-meta">
            <span>${formatSize(item.sizeBytes)} / ${item.width || 0}×${item.height || 0}</span>
            <span>${escapeHtml(dateStr)}</span>
          </div>
          <div class="lib-actions">
            <button class="btn-sm btn-primary act-edit">Edit</button>
            <button class="btn-sm act-copy-file">Copy file</button>
            <button class="btn-sm act-copy-path">Copy path</button>
            <button class="btn-sm act-reveal">Finder</button>
            <button class="btn-sm act-rename">Rename</button>
            <button class="btn-sm btn-danger-outline act-delete">Delete</button>
          </div>
        </div>
      `;

      card.querySelector('.lib-thumb-wrap').addEventListener('click', () => openInEditor(item));
      card.querySelector('.act-edit').addEventListener('click', () => openInEditor(item));
      card.querySelector('.act-copy-file').addEventListener('click', async () => {
        await api.copyVideoFile(item.filePath);
        showToast('Video file copied — paste directly into chat, email, or Finder.');
      });
      card.querySelector('.act-copy-path').addEventListener('click', async () => {
        await api.copyFilePath(item.filePath);
        showToast('File path copied.');
      });
      card.querySelector('.act-reveal').addEventListener('click', () => api.revealInFinder(item.filePath));
      card.querySelector('.act-rename').addEventListener('click', async () => {
        const curBase = item.fileName.replace(/\.mp4$/i, '');
        const nextName = window.prompt('Rename recording:', curBase);
        if (!nextName || nextName.trim() === curBase) return;
        const isOpenInEditor = editor.recording && editor.recording.id === item.id;
        const snap = isOpenInEditor ? editor.releaseMediaHandle() : null;
        try {
          const updated = await api.renameRecording(item.id, nextName.trim(), item.caseId);
          if (isOpenInEditor) {
            editor.reloadAfterRename(updated, snap.prevTime, snap.wasPlaying);
          }
          await refreshLibrary();
          showToast('Recording renamed.');
        } catch (err) {
          if (isOpenInEditor) {
            editor.reloadAfterRename(item, snap.prevTime, false);
          }
          showToast(err.message);
        }
      });
      card.querySelector('.act-delete').addEventListener('click', async () => {
        if (!window.confirm(`Delete "${item.fileName}" permanently?`)) return;
        const isOpenInEditor = editor.recording && editor.recording.id === item.id;
        if (isOpenInEditor) {
          editor.releaseMediaHandle();
        }
        await api.deleteRecording(item.id);
        if (isOpenInEditor) {
          editor.clearRecording();
          document.getElementById('navEditorBtn').classList.add('hidden');
        }
        await refreshLibrary();
        showToast('Recording deleted.');
      });

      grid.appendChild(card);
    });
  }

  // Recording flow
  async function startOrStopRecording() {
    if (startStopInFlight) return;
    if (recorder.state === 'recording' || recorder.state === 'paused') {
      await handleStopRecording();
      return;
    }
    if (recorder.state !== 'idle') return;

    startStopInFlight = true;
    try {
      const perms = await refreshPermissions();
      if (!perms.screen.granted) {
        document.getElementById('permissionsModal').classList.remove('hidden');
        showToast('Screen Recording permission is required to capture video.');
        return;
      }

      const lu = state.settings.lastUsed;
      if (!lu.sourceId) {
        await refreshSources();
      }
      const chosen = state.sources.find((s) => s.id === state.settings.lastUsed.sourceId) || state.sources[0];
      if (!chosen) {
        showToast('No screen or window source selected.');
        return;
      }

      editor.pause();
      document.getElementById('audioWarningBanner').classList.add('hidden');
      stopMicMeter();
      try {
        await recorder.start({
          captureMode: lu.captureMode,
          sourceId: chosen.id,
          sourceName: chosen.name,
          displayId: chosen.display_id,
          quality: lu.quality,
          caseId: document.getElementById('caseIdInput').value.trim(),
          cameraEnabled: Boolean(lu.cameraEnabled) && perms.camera.granted,
          cameraVisible: state.settings.bubbleVisible !== false,
          cameraDeviceId: document.getElementById('cameraSelect').value,
          micEnabled: Boolean(lu.micEnabled) && perms.microphone.granted,
          micDeviceId: document.getElementById('micSelect').value,
          micMuted: state.micMuted,
          computerAudio: Boolean(lu.computerAudio),
          countdown: Boolean(lu.countdown),
          clickHighlight: Boolean(lu.clickHighlight),
          keystrokeOverlay: Boolean(lu.keystrokeOverlay)
        });
      } catch (err) {
        showToast(`Could not start recording: ${err.message}`);
        await api.setRecordingState({ status: 'idle' });
        startMicMeter();
      }
    } finally {
      startStopInFlight = false;
    }
  }

  async function handleStopRecording() {
    if (stopInFlight) return;
    stopInFlight = true;
    try {
      showToast('Finalizing MP4 recording...');
      const entry = await recorder.stop();
      startMicMeter();
      if (!entry) return;

      state.lastSavedEntry = entry;
      document.getElementById('postRecordTitle').textContent = `Saved: ${entry.fileName}`;
      document.getElementById('postRecordSub').textContent =
        `${formatDuration(entry.durationSec)} / ${formatSize(entry.sizeBytes)} / ${entry.width}×${entry.height}`;
      document.getElementById('postRecordBanner').classList.remove('hidden');

      await refreshLibrary();
      openInEditor(entry);
      showToast('Recording saved as MP4.');
    } catch (err) {
      showToast(`Error finalizing recording: ${err.message}`);
      startMicMeter();
    } finally {
      stopInFlight = false;
    }
  }

  recorder.onStateChange = (st) => {
    const bigBtn = document.getElementById('bigRecordBtn');
    const bigLabel = document.getElementById('bigRecordLabel');
    const bigIcon = document.getElementById('bigRecordIcon');
    const aperture = document.getElementById('tallyAperture');
    const liveRow = document.getElementById('liveControlsRow');
    const stateLbl = document.getElementById('liveStateLabel');
    const pauseBtn = document.getElementById('homePauseBtn');
    const timerEl = document.getElementById('liveTimerText');

    const recProgress = document.getElementById('recordingProgressCard');
    const recProgressFill = document.getElementById('recordingProgressFill');
    const recProgressPct = document.getElementById('recordingProgressPct');

    const active = st === 'recording' || st === 'paused';
    bigBtn.classList.toggle('is-recording', active);
    bigBtn.disabled = st === 'countdown' || st === 'finalizing';
    liveRow.classList.toggle('hidden', !active);
    aperture.setAttribute('data-state', st || 'idle');

    if (st === 'finalizing') {
      recProgress.classList.remove('hidden');
      recProgressFill.style.width = '0%';
      recProgressPct.textContent = '0%';
    } else {
      recProgress.classList.add('hidden');
    }

    if (st === 'countdown') {
      bigLabel.textContent = 'Starting...';
      stateLbl.textContent = 'Countdown';
    } else if (st === 'recording') {
      bigLabel.textContent = 'Stop recording';
      bigIcon.innerHTML = '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none"/>';
      stateLbl.textContent = 'Recording';
      pauseBtn.textContent = 'Pause (⌘⇧P)';
    } else if (st === 'paused') {
      bigLabel.textContent = 'Stop recording';
      bigIcon.innerHTML = '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none"/>';
      stateLbl.textContent = 'Paused';
      pauseBtn.textContent = 'Resume (⌘⇧P)';
    } else if (st === 'finalizing') {
      bigLabel.textContent = 'Saving MP4...';
      stateLbl.textContent = 'Encoding MP4';
    } else {
      bigLabel.textContent = 'Start recording';
      bigIcon.innerHTML = '<circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="2.4" fill="currentColor" stroke="none"/>';
      stateLbl.textContent = 'Ready';
      timerEl.textContent = '00:00';
    }
  };

  recorder.onElapsed = (sec) => {
    document.getElementById('liveTimerText').textContent = formatDuration(sec);
  };

  recorder.onNotice = (msg) => showToast(msg, 4500);
  recorder.onAudioWarning = (msg) => {
    document.getElementById('audioWarningText').textContent = msg;
    document.getElementById('audioWarningBanner').classList.remove('hidden');
    showToast(msg, 6000);
  };
  recorder.onAutoStop = () => handleStopRecording();

  // 3-second mic/camera self-test
  async function runSelfTest() {
    const runBtn = document.getElementById('selfTestRunBtn');
    const statusEl = document.getElementById('selfTestStatus');
    const meterEl = document.getElementById('selfTestMeter');
    const vidEl = document.getElementById('selfTestVideo');

    runBtn.disabled = true;
    vidEl.srcObject = null;
    vidEl.src = '';
    vidEl.controls = false;
    statusEl.textContent = 'Recording 3s test...';

    let stream = null;
    let ctx = null;
    let raf = null;

    try {
      const micId = document.getElementById('micSelect').value;
      const camId = document.getElementById('cameraSelect').value;
      const hasCam = state.permissions.camera.granted && camId;
      const hasMic = state.permissions.microphone.granted;

      if (!hasCam && !hasMic) {
        statusEl.textContent = 'Grant Camera or Microphone permission first.';
        runBtn.disabled = false;
        return;
      }

      stream = await navigator.mediaDevices.getUserMedia({
        video: hasCam ? { deviceId: { exact: camId }, width: { ideal: 640 }, height: { ideal: 360 } } : false,
        audio: hasMic ? (micId ? { deviceId: { exact: micId } } : true) : false
      });

      vidEl.srcObject = stream;
      vidEl.muted = true;
      await vidEl.play().catch(() => {});

      if (hasMic) {
        ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const loop = () => {
          if (!ctx) return;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i += 1) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          meterEl.style.width = `${Math.min(100, Math.round(Math.sqrt(sum / buf.length) * 340))}%`;
          raf = requestAnimationFrame(loop);
        };
        loop();
      }

      const chunks = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      await new Promise((resolve) => {
        mr.onstop = resolve;
        mr.start();
        setTimeout(() => mr.stop(), 3000);
      });

      if (raf) cancelAnimationFrame(raf);
      if (ctx) await ctx.close().catch(() => {});
      ctx = null;
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
      meterEl.style.width = '0%';

      const blob = new Blob(chunks, { type: mr.mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob);
      vidEl.srcObject = null;
      vidEl.src = url;
      vidEl.muted = false;
      vidEl.controls = true;
      statusEl.textContent = 'Playing back your 3s test clip...';
      await vidEl.play().catch(() => {});
      vidEl.onended = () => {
        statusEl.textContent = 'Self-test complete.';
      };
    } catch (err) {
      statusEl.textContent = `Self-test failed: ${err.message}`;
    } finally {
      if (raf) cancelAnimationFrame(raf);
      if (ctx) ctx.close().catch(() => {});
      if (stream) stream.getTracks().forEach((t) => t.stop());
      runBtn.disabled = false;
    }
  }

  // Crash recovery check
  async function checkRecovery() {
    const items = await api.checkRecoverableRecordings();
    if (!items || items.length === 0) return;
    const modal = document.getElementById('recoveryModal');
    const list = document.getElementById('recoveryList');
    list.innerHTML = '';

    items.forEach((it) => {
      const row = document.createElement('div');
      row.className = 'perm-row';
      row.innerHTML = `
        <div>
          <div style="font-weight:600;">${escapeHtml(it.sourceTitle || 'Unfinished Recording')}</div>
          <div class="helper-text mono-readout">
            ${new Date(it.createdAt).toLocaleString()} / ${formatSize(it.sizeBytes)}${it.caseId ? ` / Case ${escapeHtml(it.caseId)}` : ''}
          </div>
        </div>
        <div class="row-inline">
          <button class="btn-sm btn-discard">Discard</button>
          <button class="btn-sm btn-primary btn-recover">Recover MP4</button>
        </div>
      `;
      row.querySelector('.btn-recover').addEventListener('click', async (e) => {
        e.target.disabled = true;
        e.target.textContent = 'Recovering...';
        try {
          const entry = await api.recoverRecording(it.sessionId);
          row.remove();
          await refreshLibrary();
          openInEditor(entry);
          showToast('Recovered unfinished recording into MP4.');
          if (list.children.length === 0) modal.classList.add('hidden');
        } catch (err) {
          showToast(`Recovery failed: ${err.message}`);
          e.target.disabled = false;
          e.target.textContent = 'Recover MP4';
        }
      });
      row.querySelector('.btn-discard').addEventListener('click', async () => {
        await api.discardRecovery(it.sessionId);
        row.remove();
        if (list.children.length === 0) modal.classList.add('hidden');
      });
      list.appendChild(row);
    });

    modal.classList.remove('hidden');
  }

  function openSettingsModal() {
    editor.pause();
    const s = state.settings;
    document.getElementById('setSaveFolderInput').value = s.saveFolder;
    document.getElementById('setDefaultQuality').value = s.defaultQuality || '1080p';
    document.getElementById('setBubbleSize').value = s.bubbleSize || 'M';
    document.getElementById('setBubbleCorner').value = s.bubbleCorner || 'bottom-right';
    document.getElementById('setMenuBarToggle').checked = Boolean(s.menuBarIcon);
    document.getElementById('setCountdownToggle').checked = Boolean(s.countdown);
    document.getElementById('setComputerAudioToggle').checked = Boolean(s.computerAudioDefault);
    updateSystemAudioHints();
    document.getElementById('settingsModal').classList.remove('hidden');
  }

  function wireUIEvents() {
    document.getElementById('navHomeBtn').addEventListener('click', () => showView('home'));
    document.getElementById('navEditorBtn').addEventListener('click', () => showView('editor'));
    document.getElementById('edBackBtn').addEventListener('click', () => showView('home'));

    document.getElementById('bigRecordBtn').addEventListener('click', startOrStopRecording);
    document.getElementById('homePauseBtn').addEventListener('click', () => recorder.togglePause());
    document.getElementById('homeMarkerBtn').addEventListener('click', () => {
      const m = recorder.addChapterMarker();
      if (m) showToast(`Added "${m.title}" at ${m.timeSec.toFixed(1)}s`);
    });

    document.getElementById('caseIdInput').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { caseId: e.target.value.trim() } });
    });

    document.getElementById('refreshSourcesBtn').addEventListener('click', refreshSources);

    document.getElementById('captureModeSeg').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn) return;
      state.settings = await api.updateSettings({
        lastUsed: { captureMode: btn.dataset.mode, sourceId: '' }
      });
      syncHomeControlsFromSettings();
      await refreshSources();
    });

    document.getElementById('qualitySeg').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-quality]');
      if (!btn) return;
      state.settings = await api.updateSettings({ lastUsed: { quality: btn.dataset.quality } });
      syncHomeControlsFromSettings();
    });

    document.getElementById('micSelect').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { micDeviceId: e.target.value } });
      startMicMeter();
    });

    document.getElementById('micMuteBtn').addEventListener('click', () => {
      state.micMuted = !state.micMuted;
      document.getElementById('micMuteBtn').textContent = state.micMuted ? 'Unmute' : 'Mute';
      document.getElementById('micStatusNote').textContent = state.micMuted ? 'Mic muted' : 'Mic on';
      if (recorder.state === 'recording' || recorder.state === 'paused') {
        recorder.toggleMicMute();
      } else {
        startMicMeter();
      }
      updateSummaryText();
    });

    document.getElementById('cameraSelect').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { cameraDeviceId: e.target.value } });
      if (state.bubblePreviewActive) {
        await api.updateBubbleConfig({ previewActive: true, deviceId: e.target.value });
      }
    });

    document.getElementById('cameraToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { cameraEnabled: e.target.checked } });
      if (recorder.state === 'recording' || recorder.state === 'paused') {
        await recorder.setCameraEnabled(e.target.checked, {
          cameraDeviceId: document.getElementById('cameraSelect').value
        });
      }
      if (!e.target.checked && state.bubblePreviewActive) {
        state.bubblePreviewActive = false;
        await api.setBubbleStreamActive(false);
        document.getElementById('bubblePreviewBtn').textContent = 'Preview';
      }
      updateSummaryText();
    });

    document.getElementById('bubbleSizeSeg').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-size]');
      if (!btn) return;
      state.settings = await api.updateBubbleConfig({
        size: btn.dataset.size,
        previewActive: state.bubblePreviewActive,
        deviceId: document.getElementById('cameraSelect').value
      });
      syncHomeControlsFromSettings();
    });

    document.getElementById('bubbleCornerSelect').addEventListener('change', async (e) => {
      state.settings = await api.updateBubbleConfig({
        corner: e.target.value,
        previewActive: state.bubblePreviewActive,
        deviceId: document.getElementById('cameraSelect').value
      });
    });

    document.getElementById('bubbleMirrorBtn').addEventListener('click', async () => {
      state.settings = await api.updateBubbleConfig({
        mirrored: !state.settings.bubbleMirrored,
        previewActive: state.bubblePreviewActive,
        deviceId: document.getElementById('cameraSelect').value
      });
      syncHomeControlsFromSettings();
    });

    document.getElementById('bubblePreviewBtn').addEventListener('click', async () => {
      state.bubblePreviewActive = !state.bubblePreviewActive;
      await api.updateBubbleConfig({
        visible: true,
        previewActive: state.bubblePreviewActive,
        deviceId: document.getElementById('cameraSelect').value
      });
      document.getElementById('bubblePreviewBtn').textContent = state.bubblePreviewActive ? 'Hide Preview' : 'Preview';
    });

    document.getElementById('computerAudioToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { computerAudio: e.target.checked } });
      updateSummaryText();
    });
    document.getElementById('countdownToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { countdown: e.target.checked } });
    });
    document.getElementById('clickRingToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { clickHighlight: e.target.checked } });
    });
    document.getElementById('keystrokeToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ lastUsed: { keystrokeOverlay: e.target.checked } });
    });

    document.getElementById('saveCustomPresetBtn').addEventListener('click', async () => {
      const inp = document.getElementById('customPresetNameInput');
      const name = inp.value.trim();
      if (!name) return showToast('Enter a name for your custom preset.');
      state.presets = await api.saveCustomPreset({ name, settings: state.settings.lastUsed });
      inp.value = '';
      renderPresets();
      showToast(`Saved preset "${name}".`);
    });

    document.getElementById('librarySearchInput').addEventListener('input', renderLibrary);
    document.getElementById('clearLibrarySearchBtn').addEventListener('click', () => {
      document.getElementById('librarySearchInput').value = '';
      renderLibrary();
    });
    document.getElementById('audioWarningDismissBtn').addEventListener('click', () => {
      document.getElementById('audioWarningBanner').classList.add('hidden');
    });

    // Post-record quick share buttons
    document.getElementById('postCopyFileBtn').addEventListener('click', async () => {
      if (!state.lastSavedEntry) return;
      await api.copyVideoFile(state.lastSavedEntry.filePath);
      showToast('Video file copied to clipboard.');
    });
    document.getElementById('postCopyPathBtn').addEventListener('click', async () => {
      if (!state.lastSavedEntry) return;
      await api.copyFilePath(state.lastSavedEntry.filePath);
      showToast('File path copied.');
    });
    document.getElementById('postRevealBtn').addEventListener('click', () => {
      if (state.lastSavedEntry) api.revealInFinder(state.lastSavedEntry.filePath);
    });
    document.getElementById('postEditBtn').addEventListener('click', () => {
      if (state.lastSavedEntry) openInEditor(state.lastSavedEntry);
    });

    // Permissions modal buttons
    document.getElementById('btnOpenPermissions').addEventListener('click', async () => {
      editor.pause();
      await refreshPermissions();
      document.getElementById('permissionsModal').classList.remove('hidden');
    });
    document.getElementById('permBannerFixBtn').addEventListener('click', async () => {
      await refreshPermissions();
      document.getElementById('permissionsModal').classList.remove('hidden');
    });
    document.getElementById('permScreenRequestBtn').addEventListener('click', async () => {
      renderPermissions(await api.requestPermission('screen'));
    });
    document.getElementById('permScreenOpenBtn').addEventListener('click', () => api.openPermissionSettings('screen'));
    document.getElementById('permCameraRequestBtn').addEventListener('click', async () => {
      renderPermissions(await api.requestPermission('camera'));
      await populateMediaDevices();
    });
    document.getElementById('permCameraOpenBtn').addEventListener('click', () => api.openPermissionSettings('camera'));
    document.getElementById('permMicRequestBtn').addEventListener('click', async () => {
      renderPermissions(await api.requestPermission('microphone'));
      await populateMediaDevices();
    });
    document.getElementById('permMicOpenBtn').addEventListener('click', () => api.openPermissionSettings('microphone'));
    document.getElementById('permRefreshBtn').addEventListener('click', async () => {
      await refreshPermissions();
      await populateMediaDevices();
      await refreshSources();
    });
    document.getElementById('relaunchAppBtn').addEventListener('click', () => api.relaunchApp());
    document.getElementById('permContinueBtn').addEventListener('click', () => {
      document.getElementById('permissionsModal').classList.add('hidden');
      if (!state.settings.firstRunCompleted) {
        document.getElementById('welcomeSavePath').textContent = state.settings.saveFolder;
        document.getElementById('welcomeModal').classList.remove('hidden');
      }
    });

    document.getElementById('welcomeDoneBtn').addEventListener('click', async () => {
      state.settings = await api.markFirstRunComplete();
      document.getElementById('welcomeModal').classList.add('hidden');
    });

    // Self-test modal
    document.getElementById('btnSelfTest').addEventListener('click', () => {
      editor.pause();
      document.getElementById('selfTestModal').classList.remove('hidden');
    });
    document.getElementById('selfTestCloseBtn').addEventListener('click', () => {
      const vid = document.getElementById('selfTestVideo');
      vid.pause();
      vid.src = '';
      document.getElementById('selfTestModal').classList.add('hidden');
    });
    document.getElementById('selfTestRunBtn').addEventListener('click', runSelfTest);

    document.getElementById('recoveryDismissBtn').addEventListener('click', () => {
      document.getElementById('recoveryModal').classList.add('hidden');
    });

    // Settings modal
    document.getElementById('btnOpenSettings').addEventListener('click', openSettingsModal);
    document.getElementById('setPickFolderBtn').addEventListener('click', async () => {
      const folder = await api.pickSaveFolder();
      if (folder) {
        state.settings.saveFolder = folder;
        document.getElementById('setSaveFolderInput').value = folder;
        document.getElementById('emptySaveFolder').textContent = folder;
        showToast('Save folder updated.');
      }
    });
    document.getElementById('setDefaultQuality').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ defaultQuality: e.target.value });
    });
    document.getElementById('setBubbleSize').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ bubbleSize: e.target.value });
      syncHomeControlsFromSettings();
    });
    document.getElementById('setBubbleCorner').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ bubbleCorner: e.target.value, bubblePosition: null });
      syncHomeControlsFromSettings();
    });
    document.getElementById('setMenuBarToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ menuBarIcon: e.target.checked });
    });
    document.getElementById('setCountdownToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ countdown: e.target.checked });
    });
    document.getElementById('setComputerAudioToggle').addEventListener('change', async (e) => {
      state.settings = await api.updateSettings({ computerAudioDefault: e.target.checked });
    });
    document.getElementById('setOpenPermissionsBtn').addEventListener('click', async () => {
      document.getElementById('settingsModal').classList.add('hidden');
      await refreshPermissions();
      document.getElementById('permissionsModal').classList.remove('hidden');
    });
    document.getElementById('setCheckUpdatesBtn').addEventListener('click', async () => {
      const btn = document.getElementById('setCheckUpdatesBtn');
      const status = document.getElementById('setUpdateStatus');
      btn.disabled = true;
      status.textContent = 'Checking for updates...';
      try {
        const res = await api.checkForUpdates();
        if (res && res.updateAvailable) {
          status.textContent = `Update available: v${res.latestVersion}`;
          showToast(`QuickCast v${res.latestVersion} is available.`);
        } else if (res && res.error) {
          status.textContent = res.error;
          showToast(res.error);
        } else {
          status.textContent = `Up to date (v${(res && res.currentVersion) || '1.0.1'})`;
          showToast('You are running the latest version.');
        }
      } catch (err) {
        status.textContent = `Update check failed: ${err.message}`;
        showToast(status.textContent);
      } finally {
        btn.disabled = false;
      }
    });
    document.getElementById('setCloseBtn').addEventListener('click', () => {
      document.getElementById('settingsModal').classList.add('hidden');
    });

    api.onProgress(({ task, pct }) => {
      if (task === 'finalize') {
        document.getElementById('recordingProgressFill').style.width = `${pct}%`;
        document.getElementById('recordingProgressPct').textContent = `${pct}%`;
      }
    });

    // Global & control bar commands
    api.onControlCommand(({ action }) => {
      if (action === 'toggle-record') {
        startOrStopRecording();
      } else if (action === 'stop') {
        handleStopRecording();
      } else if (action === 'toggle-pause') {
        recorder.togglePause();
      } else if (action === 'toggle-mic') {
        document.getElementById('micMuteBtn').click();
      } else if (action === 'toggle-camera') {
        recorder.toggleCamera({
          cameraDeviceId: document.getElementById('cameraSelect').value
        });
      } else if (action === 'add-marker') {
        const m = recorder.addChapterMarker();
        if (m) showToast(`Chapter marker dropped at ${m.timeSec.toFixed(1)}s`);
      }
    });

    api.onOpenSettings(openSettingsModal);
    api.onOpenPermissions(async () => {
      await refreshPermissions();
      document.getElementById('permissionsModal').classList.remove('hidden');
    });
  }

  async function init() {
    const boot = await api.getBootstrap();
    state.settings = boot.settings;
    state.presets = boot.presets;
    state.library = boot.library;

    wireUIEvents();
    renderPermissions(boot.permissions);
    syncHomeControlsFromSettings();
    renderPresets();
    renderLibrary();
    await populateMediaDevices();
    await refreshSources();

    const permsMissing =
      !boot.permissions.screen.granted ||
      !boot.permissions.camera.granted ||
      !boot.permissions.microphone.granted;

    if (!boot.settings.firstRunCompleted || permsMissing) {
      document.getElementById('permissionsModal').classList.remove('hidden');
    }

    await checkRecovery();
  }

  window.addEventListener('DOMContentLoaded', init);
})();
