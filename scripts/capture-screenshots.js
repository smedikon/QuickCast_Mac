const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * Dev-only visual screenshot harness invoked when QUICKCAST_SCREENSHOT_DIR is set.
 * Excluded from packaged app.asar builds via electron-builder.config.js.
 * Uses 100% synthetic canvas mockups so real user screens, company data,
 * hardware IDs, and home-directory paths never appear in public documentation.
 */
function runScreenshotCapture({
  app,
  mainWindow,
  createOrShowControlBar,
  hideControlBar,
  getControlBarWindow,
  setRecordingState,
  ffmpegService,
  markQuitting
}) {
  const { execFileSync } = require('child_process');
  const outDir = path.resolve(process.env.QUICKCAST_SCREENSHOT_DIR);
  fs.mkdirSync(outDir, { recursive: true });
  mainWindow.setSize(1280, 960);
  mainWindow.center();

  mainWindow.webContents.once('did-finish-load', async () => {
    await new Promise((r) => setTimeout(r, 2000));
    const tmpDemoPng = path.join(os.tmpdir(), `quickcast-doc-frame-${Date.now()}.png`);
    const tmpDemoMp4 = path.join(os.tmpdir(), `quickcast-doc-demo-${Date.now()}.mp4`);
    const homedir = os.homedir();

    try {
      // 1. Replace source previews, device labels, permission banner, and library with 100% synthetic mockups
      await mainWindow.webContents.executeJavaScript(`
        (async () => {
          if (document.fonts && document.fonts.ready) await document.fonts.ready;

          // Ensure Full Screen mode is active and wait for any async source refresh to settle
          const screenBtn = document.querySelector('#captureModeSeg button[data-mode="screen"]');
          if (screenBtn && !screenBtn.classList.contains('active')) {
            screenBtn.click();
          }
          await new Promise((r) => setTimeout(r, 600));

          // Hide transient banners so main workbench looks clean and ready
          ['permWarningBanner', 'audioWarningBanner', 'recordingProgressCard', 'librarySearchEmpty'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
          });

          // Sanitize microphone & camera dropdowns (no real USB IDs)
          const micSel = document.getElementById('micSelect');
          if (micSel) {
            micSel.innerHTML = '<option value="default">Default — Built-in Microphone</option>';
          }
          const camSel = document.getElementById('cameraSelect');
          if (camSel) {
            camSel.innerHTML = '<option value="default">Built-in HD Camera</option>';
          }

          // Unconditionally replace Capture source cards with 100% synthetic dark desktop previews
          const makeDesktopThumb = (label, accent, isSecondary) => {
            const c = document.createElement('canvas');
            c.width = 480; c.height = 270;
            const g = c.getContext('2d');
            g.fillStyle = '#090B0E'; g.fillRect(0, 0, 480, 270);
            // Menu bar
            g.fillStyle = '#171A20'; g.fillRect(0, 0, 480, 18);
            g.fillStyle = '#969CA8'; g.fillRect(12, 6, 32, 6);
            // App window
            g.fillStyle = '#171A20'; g.fillRect(28, 30, 424, 214);
            g.fillStyle = '#1E222A'; g.fillRect(28, 30, 424, 26);
            g.fillStyle = '#EF4444'; g.beginPath(); g.arc(44, 43, 3.5, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#F2B233'; g.beginPath(); g.arc(56, 43, 3.5, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#57C885'; g.beginPath(); g.arc(68, 43, 3.5, 0, Math.PI * 2); g.fill();
            // Sidebar + code/content bars
            g.fillStyle = '#090B0E'; g.fillRect(28, 56, 108, 188);
            g.fillStyle = accent; g.fillRect(42, 74, 72, 8);
            g.fillStyle = '#2D3139'; g.fillRect(42, 94, 64, 7); g.fillRect(42, 110, 56, 7);
            if (!isSecondary) {
              g.fillStyle = '#68B5FA'; g.fillRect(156, 76, 140, 10);
              g.fillStyle = '#2D3139';
              g.fillRect(156, 100, 260, 8);
              g.fillRect(156, 118, 220, 8);
              g.fillRect(156, 136, 240, 8);
              g.fillStyle = '#1E222A'; g.fillRect(156, 162, 268, 64);
              g.fillStyle = '#F2B233'; g.fillRect(172, 178, 96, 8);
              g.fillStyle = '#969CA8'; g.fillRect(172, 196, 190, 7);
            } else {
              g.fillStyle = '#57C885'; g.fillRect(156, 76, 110, 10);
              g.fillStyle = '#2D3139';
              g.fillRect(156, 102, 250, 54);
              g.fillRect(156, 168, 250, 54);
            }
            g.fillStyle = '#969CA8'; g.font = '500 11px monospace';
            g.fillText(label, 12, 260);
            return c.toDataURL('image/png');
          };

          const grid = document.getElementById('sourcesGrid');
          if (grid) {
            const thumb1 = makeDesktopThumb('2880x1800', '#68B5FA', false);
            const thumb2 = makeDesktopThumb('2560x1440', '#57C885', true);
            grid.innerHTML =
              '<button class="source-card active" type="button">' +
                '<img src="' + thumb1 + '" alt="Built-in Retina Display">' +
                '<div class="source-label">Built-in Retina Display</div>' +
              '</button>' +
              '<button class="source-card" type="button">' +
                '<img src="' + thumb2 + '" alt="External Display">' +
                '<div class="source-label">External Display</div>' +
              '</button>';
          }

          // Unconditionally populate Recent recordings with 100% synthetic thumbnails
          const libEmpty = document.getElementById('libraryEmpty');
          const libGrid = document.getElementById('libraryGrid');
          if (libEmpty && libGrid) {
            libEmpty.classList.add('hidden');
            const makeLibThumb = (title, accent, chip) => {
              const cv = document.createElement('canvas');
              cv.width = 480; cv.height = 270;
              const ctx = cv.getContext('2d');
              ctx.fillStyle = '#090B0E'; ctx.fillRect(0, 0, 480, 270);
              ctx.fillStyle = '#171A20'; ctx.fillRect(20, 18, 440, 234);
              ctx.fillStyle = '#1E222A'; ctx.fillRect(20, 18, 440, 30);
              ctx.fillStyle = accent; ctx.fillRect(36, 66, 150, 12);
              ctx.fillStyle = '#2D3139'; ctx.fillRect(36, 92, 310, 10); ctx.fillRect(36, 112, 240, 10);
              ctx.fillStyle = '#090B0E'; ctx.fillRect(36, 140, 408, 92);
              ctx.fillStyle = '#969CA8'; ctx.font = '500 13px monospace';
              ctx.fillText(chip + '  ' + title, 48, 174);
              return cv.toDataURL('image/png');
            };
            const items = [
              { file: 'ISSUE-4821 - QuickCast 2026-12-05 1042.mp4', dur: '00:42', caseId: 'ISSUE-4821', meta: '8.4 MB / 1920x1080', date: 'Dec 5, 10:42 AM', thumb: makeLibThumb('API 504 Retry Check', '#EF4444', 'WINDOW') },
              { file: 'PRJ-104 - Auth Flow Walkthrough.mp4', dur: '02:15', caseId: 'PRJ-104', meta: '21.6 MB / 1920x1080', date: 'Dec 4, 4:18 PM', thumb: makeLibThumb('OAuth PKCE Redirect Check', '#68B5FA', 'SCREEN + CAM') },
              { file: 'QuickCast 2026-12-04 1618 - clip.mp4', dur: '00:14', caseId: '', meta: '2.1 MB / 1280x720', date: 'Dec 4, 2:05 PM', thumb: makeLibThumb('Scroll Threshold Regression', '#F2B233', '720P COMPACT') }
            ];
            libGrid.innerHTML = items.map(it => (
              '<div class="lib-card">' +
                '<button class="lib-thumb-wrap" type="button">' +
                  '<img src="' + it.thumb + '" alt="' + it.file + '">' +
                  '<span class="lib-duration-badge">' + it.dur + '</span>' +
                '</button>' +
                '<div class="lib-body">' +
                  '<div class="lib-title">' + it.file + '</div>' +
                  (it.caseId ? '<div><span class="case-pill">Case ' + it.caseId + '</span></div>' : '') +
                  '<div class="lib-meta"><span>' + it.meta + '</span><span>' + it.date + '</span></div>' +
                  '<div class="lib-actions"><button class="btn-sm btn-primary">Edit</button><button class="btn-sm">Copy file</button><button class="btn-sm">Finder</button></div>' +
                '</div>' +
              '</div>'
            )).join('');
          }

          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
          const emptyPath = document.getElementById('emptySaveFolder');
          if (emptyPath && emptyPath.textContent) {
            emptyPath.textContent = emptyPath.textContent.replace(${JSON.stringify(homedir)}, '~');
          }
        })();
      `);
      await new Promise((r) => setTimeout(r, 350));
      await mainWindow.webContents.executeJavaScript(`
        document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
      `);
      await new Promise((r) => setTimeout(r, 100));
      const mainShot = await mainWindow.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'main-window-idle.png'), mainShot.toPNG());

      // 2. Capture Permissions modal
      await mainWindow.webContents.executeJavaScript(`
        (() => {
          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
          document.getElementById('permissionsModal').classList.remove('hidden');
        })();
      `);
      await new Promise((r) => setTimeout(r, 250));
      const permShot = await mainWindow.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'permissions-modal.png'), permShot.toPNG());

      // 3. Capture Settings modal (mask personal home directory with ~)
      await mainWindow.webContents.executeJavaScript(`
        (() => {
          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
          document.getElementById('btnOpenSettings').click();
          const folderInput = document.getElementById('setSaveFolderInput');
          if (folderInput && folderInput.value) {
            folderInput.value = folderInput.value.replace(${JSON.stringify(homedir)}, '~');
          }
        })();
      `);
      await new Promise((r) => setTimeout(r, 250));
      const settingsShot = await mainWindow.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'settings-modal.png'), settingsShot.toPNG());

      // 4. Switch UI into live Recording state (readout only, no capture hardware touched)
      await mainWindow.webContents.executeJavaScript(`
        (() => {
          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
          document.getElementById('caseIdInput').value = 'ISSUE-4821';
          document.getElementById('tallyAperture').setAttribute('data-state', 'recording');
          document.getElementById('liveStateLabel').textContent = 'Recording';
          document.getElementById('liveTimerText').textContent = '00:42';
          const btn = document.getElementById('bigRecordBtn');
          btn.classList.add('is-recording');
          document.getElementById('bigRecordLabel').textContent = 'Stop recording';
          document.getElementById('bigRecordIcon').innerHTML = '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none"/>';
          document.getElementById('liveControlsRow').classList.remove('hidden');
        })();
      `);
      await new Promise((r) => setTimeout(r, 300));
      const recShot = await mainWindow.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'main-window-recording.png'), recShot.toPNG());

      // 5. Capture floating control bar in active recording state with Draw tools expanded
      setRecordingState({
        status: 'recording',
        elapsedSec: 42,
        micMuted: false,
        cameraEnabled: true,
        cameraVisible: true,
        annotatorDrawing: true,
        annotatorTool: 'pen',
        annotatorLaserFade: false
      });
      createOrShowControlBar();
      const barWin = getControlBarWindow();
      if (barWin && !barWin.isDestroyed()) {
        const curB = barWin.getBounds();
        barWin.setBounds({ ...curB, width: 936, height: 54 });
        await new Promise((r) => setTimeout(r, 400));
        await barWin.webContents.executeJavaScript(`
          (() => {
            const grp = document.getElementById('drawToolsGroup');
            const drawBtn = document.getElementById('drawBtn');
            if (grp) grp.classList.remove('hidden');
            if (drawBtn) drawBtn.classList.add('active');
          })();
        `);
        await new Promise((r) => setTimeout(r, 200));
        const barShot = await barWin.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, 'floating-controlbar.png'), barShot.toPNG());
      }
      hideControlBar();

      // 6. Generate 100% synthetic 1280x720 API Inspector frame for Editor screenshot (zero real screen data)
      const demoFrameDataUrl = await mainWindow.webContents.executeJavaScript(`
        (() => {
          const c = document.createElement('canvas');
          c.width = 1280; c.height = 720;
          const g = c.getContext('2d');
          g.fillStyle = '#090B0E'; g.fillRect(0, 0, 1280, 720);
          // Window frame
          g.fillStyle = '#171A20'; g.fillRect(48, 36, 1184, 648);
          g.strokeStyle = '#2D3139'; g.lineWidth = 2; g.strokeRect(48, 36, 1184, 648);
          // Window titlebar
          g.fillStyle = '#1E222A'; g.fillRect(48, 36, 1184, 44);
          g.fillStyle = '#EF4444'; g.beginPath(); g.arc(76, 58, 6, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#F2B233'; g.beginPath(); g.arc(98, 58, 6, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#57C885'; g.beginPath(); g.arc(120, 58, 6, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#EFF1F5'; g.font = '600 15px -apple-system, sans-serif';
          g.fillText('API Inspector — Checkout Service (ISSUE-4821)', 152, 63);
          // Sensitive token banner right inside Blur #1 region [0.06, 0.08, 0.30, 0.16]
          g.fillStyle = '#090B0E'; g.fillRect(88, 96, 356, 72);
          g.fillStyle = '#969CA8'; g.font = '500 13px monospace';
          g.fillText('Authorization: Bearer demo_secret_9821', 102, 124);
          g.fillText('Tenant: staging-sandbox-04', 102, 148);
          // Request / Response split panels
          g.fillStyle = '#090B0E'; g.fillRect(88, 192, 530, 456);
          g.fillStyle = '#090B0E'; g.fillRect(646, 192, 546, 456);
          g.fillStyle = '#68B5FA'; g.font = '600 15px monospace';
          g.fillText('POST /v2/checkout/retry', 114, 230);
          g.fillStyle = '#EF4444';
          g.fillText('504 Gateway Timeout (1,842 ms)', 672, 230);
          g.fillStyle = '#969CA8'; g.font = '400 14px monospace';
          ['{', '  "orderId": "ord_94812",', '  "retryAttempt": 3,', '  "idempotencyKey": "idk_7721a"', '}'].forEach((ln, idx) => {
            g.fillText(ln, 114, 274 + idx * 28);
          });
          ['{', '  "error": "UPSTREAM_TIMEOUT",', '  "status": 504,', '  "traceId": "tr_4821_checkout"', '}'].forEach((ln, idx) => {
            g.fillText(ln, 672, 274 + idx * 28);
          });
          return c.toDataURL('image/png');
        })();
      `);
      fs.writeFileSync(tmpDemoPng, Buffer.from(demoFrameDataUrl.split(',')[1], 'base64'));

      const ffmpegBin = ffmpegService.resolveFfmpegPath();
      execFileSync(
        ffmpegBin,
        [
          '-y', '-hide_banner',
          '-loop', '1', '-i', tmpDemoPng,
          '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
          '-t', '24',
          '-r', '30',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-shortest',
          tmpDemoMp4
        ],
        { stdio: 'ignore' }
      );
      const demoUrl = `file://${encodeURI(tmpDemoMp4)}`;
      await mainWindow.webContents.executeJavaScript(`
        (async () => {
          document.getElementById('homeView').classList.add('hidden');
          document.getElementById('editorView').classList.remove('hidden');
          document.getElementById('navHomeBtn').classList.remove('active');
          const navEd = document.getElementById('navEditorBtn');
          navEd.classList.remove('hidden');
          navEd.classList.add('active');

          document.getElementById('editorTitle').textContent = 'ISSUE-4821 - QuickCast 2026-12-05 1042.mp4';
          document.getElementById('editorSubtitle').textContent = '1280×720 / 4.2 MB / Case ISSUE-4821';

          const vid = document.getElementById('editorVideo');
          await new Promise((resolve) => {
            vid.onloadeddata = resolve;
            vid.src = ${JSON.stringify(demoUrl)};
          });
          vid.currentTime = 4.0;
          await new Promise((resolve) => {
            vid.onseeked = resolve;
          });

          document.getElementById('trimStartInput').value = '2.0';
          document.getElementById('trimEndInput').value = '22.0';
          document.getElementById('cutStartInput').value = '9.0';
          document.getElementById('cutEndInput').value = '13.0';
          document.getElementById('edTimeDisplay').textContent = '00:04.0 / 00:24.0';
          document.getElementById('edKeptDisplay').textContent = 'Kept: 16.0s';

          document.getElementById('trimStartHandle').style.left = '8.33%';
          document.getElementById('trimEndHandle').style.left = '91.67%';
          const keptBar = document.getElementById('timelineKeptBar');
          keptBar.style.left = '8.33%';
          keptBar.style.width = '83.34%';
          document.getElementById('timelinePlayhead').style.left = '16.67%';
          document.getElementById('timelineCutsLayer').innerHTML =
            '<div class="timeline-cut-band" style="left:37.5%;width:16.67%;"></div>';
          document.getElementById('timelineMarkersLayer').innerHTML =
            '<div class="timeline-marker-pin" style="left:12%;"></div><div class="timeline-marker-pin" style="left:62%;"></div>';

          document.getElementById('cutsList').innerHTML =
            '<div class="list-item-row"><span class="mono-readout">Cut 1: 9.0s to 13.0s</span><button class="btn-sm btn-icon btn-quiet" aria-label="Remove Cut 1"><svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>';
          document.getElementById('blursList').innerHTML =
            '<div class="list-item-row" style="flex-direction:column;align-items:stretch;"><div class="row-inline" style="justify-content:space-between;"><strong>Blur #1</strong><button class="btn-sm btn-danger-outline">Delete</button></div><div class="row-inline"><label class="helper-text">From <input type="number" step="0.1" value="2.0" style="width:62px;padding:3px 6px;"></label><label class="helper-text">To <input type="number" step="0.1" value="7.5" style="width:62px;padding:3px 6px;"></label></div></div>';
          document.getElementById('markersList').innerHTML =
            '<div class="list-item-row"><button class="btn-sm mono-readout">3.0s</button><input type="text" value="Trigger 504 error" style="flex:1;padding:4px 6px;"><button class="btn-sm btn-icon btn-quiet" aria-label="Delete marker"><svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>';

          const cvs = document.getElementById('blurOverlayCanvas');
          cvs.width = cvs.clientWidth;
          cvs.height = cvs.clientHeight;
          const ctx = cvs.getContext('2d');
          const bx = cvs.width * 0.06;
          const by = cvs.height * 0.12;
          const bw = cvs.width * 0.30;
          const bh = cvs.height * 0.13;
          ctx.fillStyle = 'rgba(21, 37, 56, 0.85)';
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeStyle = '#68B5FA';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 3]);
          ctx.strokeRect(bx, by, bw, bh);
          ctx.setLineDash([]);
          ctx.fillStyle = '#EFF1F5';
          ctx.strokeStyle = '#68B5FA';
          ctx.lineWidth = 1.5;
          [[bx, by], [bx + bw, by], [bx, by + bh], [bx + bw, by + bh]].forEach(([hx, hy]) => {
            ctx.fillRect(hx - 4, hy - 4, 8, 8);
            ctx.strokeRect(hx - 4, hy - 4, 8, 8);
          });

          const wf = document.getElementById('timelineWaveformCanvas');
          if (wf && wf.clientWidth > 0 && wf.clientHeight > 0) {
            wf.width = wf.clientWidth;
            wf.height = wf.clientHeight;
            const wctx = wf.getContext('2d');
            wctx.fillStyle = 'rgba(104, 181, 250, 0.38)';
            const bars = 96;
            const step = wf.width / bars;
            const mid = wf.height / 2;
            for (let i = 0; i < bars; i++) {
              const amp = 0.2 + 0.65 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.13));
              const h = Math.max(3, amp * (wf.height - 6));
              wctx.fillRect(i * step + 1, mid - h / 2, Math.max(1.5, step - 2), h);
            }
          }
          document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.add('hidden'));
        })();
      `);
      await new Promise((r) => setTimeout(r, 350));
      const editorShot = await mainWindow.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'editor-view.png'), editorShot.toPNG());

      console.log(JSON.stringify({ screenshotsCaptured: true, outDir }));
    } catch (err) {
      console.error('SCREENSHOT_FAIL:', err);
      process.exit(1);
    } finally {
      if (fs.existsSync(tmpDemoPng)) {
        try { fs.unlinkSync(tmpDemoPng); } catch {}
      }
      if (fs.existsSync(tmpDemoMp4)) {
        try { fs.unlinkSync(tmpDemoMp4); } catch {}
      }
      markQuitting();
      app.quit();
    }
  });
}

module.exports = { runScreenshotCapture };
