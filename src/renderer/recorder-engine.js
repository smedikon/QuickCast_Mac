(function (global) {
  class RecorderEngine {
    constructor(api) {
      this.api = api;
      this.state = 'idle'; // idle | countdown | recording | paused | finalizing
      this.sessionId = null;

      this.screenStream = null;
      this.camStream = null;
      this.micStream = null;
      this.sysAudioStream = null;

      this.audioCtx = null;
      this.micGain = null;
      this.sysGain = null;
      this.destNode = null;

      this.screenVideo = null;
      this.camVideo = null;
      this.canvas = null;
      this.ctx = null;
      this.worker = null;
      this.mediaRecorder = null;

      this.micMuted = false;
      this.cameraEnabled = false;
      this.cameraDeviceId = '';
      this.bubbleGeometry = {
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        pxSize: 176,
        size: 'M',
        mirrored: true,
        visible: true,
        displayBounds: { x: 0, y: 0, width: 1920, height: 1080 }
      };

      this.captureMode = 'screen';
      this.sourceId = '';
      this.sourceName = '';
      this.cgWindowId = null;
      this.windowBounds = null;
      this.region = null;
      this.cropRect = null;
      this.displayBounds = { x: 0, y: 0, width: 1920, height: 1080 };
      this.quality = '1080p';
      this.fps = 30;
      this.caseId = '';
      this.clickHighlight = false;
      this.keystrokeOverlay = false;

      this.clickEffects = [];
      this.keyEffects = [];
      this.chapters = [];

      this.elapsedMs = 0;
      this.lastTickAt = 0;
      this.timerInterval = null;
      this.windowPollInterval = null;
      this.chunkQueue = Promise.resolve();
      this.onStateChange = () => {};
      this.onElapsed = () => {};
      this.onChaptersChange = () => {};
      this.onNotice = () => {};
      this.onAudioWarning = () => {};
      this.onAutoStop = null;

      this._unsubInput = this.api.onInputEvent((ev) => this._handleInputEvent(ev));
      this._unsubBubble = this.api.onBubbleGeometry((geom) => {
        if (geom) {
          this.bubbleGeometry = { ...this.bubbleGeometry, ...geom };
        }
      });
    }

    _handleInputEvent(ev) {
      if (this.state !== 'recording') return;
      const now = performance.now();
      if (ev.type === 'click' && this.clickHighlight) {
        this.clickEffects.push({
          x: ev.x,
          y: ev.y,
          button: ev.button,
          startedAt: now,
          durationMs: 480
        });
      } else if (ev.type === 'key' && this.keystrokeOverlay && ev.label) {
        this.keyEffects.push({
          label: ev.label,
          startedAt: now,
          durationMs: 1500
        });
        if (this.keyEffects.length > 4) {
          this.keyEffects.shift();
        }
      }
    }

    async detectVirtualAudioDevices() {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        return devices.filter(
          (d) =>
            d.kind === 'audioinput' &&
            /blackhole|soundflower|loopback|existential/i.test(d.label || '')
        );
      } catch {
        return [];
      }
    }

    async acquireSystemAudio(sourceId) {
      // 1. Try native macOS ScreenCaptureKit / CoreAudio loopback via getDisplayMedia
      try {
        const sysCheck = await this.api.checkSystemAudioSupport();
        if (sysCheck && sysCheck.nativeLoopbackSupported) {
          const dispStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true
          });
          const audioTracks = dispStream.getAudioTracks();
          const hasLiveAudio = audioTracks.some((t) => t.readyState === 'live');
          if (hasLiveAudio) {
            return {
              stream: dispStream,
              hasVideo: dispStream.getVideoTracks().length > 0,
              mode: 'native-loopback',
              notice: null
            };
          }
          // Close unused display stream if audio didn't attach
          dispStream.getTracks().forEach((t) => t.stop());
        }
      } catch {
        // Fallback below
      }

      // 2. Fallback: look for BlackHole virtual audio driver
      const virtualDevices = await this.detectVirtualAudioDevices();
      if (virtualDevices.length > 0) {
        try {
          const bhStream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: { exact: virtualDevices[0].deviceId } },
            video: false
          });
          return {
            stream: bhStream,
            hasVideo: false,
            mode: 'virtual-driver',
            notice: `Using virtual audio device: ${virtualDevices[0].label}`
          };
        } catch {
          // continue to graceful degradation
        }
      }

      return {
        stream: null,
        hasVideo: false,
        mode: 'unavailable',
        notice:
          'Computer audio loopback is unavailable on this macOS setup and BlackHole was not detected. Recording with microphone only.'
      };
    }

    async acquireDesktopVideo(sourceId) {
      const constraints = {
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: sourceId,
            maxFrameRate: this.fps || 30
          }
        }
      };
      return navigator.mediaDevices.getUserMedia(constraints);
    }

    async start(opts) {
      if (this.state !== 'idle') {
        throw new Error('A recording is already active.');
      }

      this.captureMode = opts.captureMode || 'screen';
      this.sourceId = opts.sourceId;
      this.sourceName = opts.sourceName || 'Display';
      this.quality = opts.quality === '720p' ? '720p' : '1080p';
      this.fps = opts.fps === 60 ? 60 : 30;
      this.region = this.captureMode === 'region' && opts.region ? opts.region : null;
      this.cropRect = null;
      this.caseId = opts.caseId || '';
      this.clickHighlight = Boolean(opts.clickHighlight);
      this.keystrokeOverlay = Boolean(opts.keystrokeOverlay);
      this.micMuted = Boolean(opts.micMuted);
      this.cameraEnabled = Boolean(opts.cameraEnabled);
      this.cameraDeviceId = opts.cameraDeviceId || '';
      this.chapters = [];
      this.clickEffects = [];
      this.keyEffects = [];
      this.elapsedMs = 0;

      // Resolve display bounds or CGWindowID
      this.cgWindowId = null;
      this.windowBounds = null;
      const displays = await this.api.getDisplays();
      const matchedDisp =
        displays.find((d) => String(d.id) === String(opts.displayId)) ||
        displays.find((d) => d.isPrimary) ||
        displays[0];
      this.displayBounds = matchedDisp ? matchedDisp.bounds : { x: 0, y: 0, width: 1920, height: 1080 };

      if (this.captureMode === 'window' && this.sourceId.startsWith('window:')) {
        const parts = this.sourceId.split(':');
        const wid = Number(parts[1]);
        if (Number.isFinite(wid) && wid > 0) {
          this.cgWindowId = wid;
          const info = await this.api.getWindowInfo(wid);
          if (info && info.exists) {
            this.windowBounds = info;
            if (info.ownerName || info.title) {
              this.sourceName = [info.ownerName, info.title].filter(Boolean).join(' — ');
            }
          }
        }
      }

      this._setState('countdown');
      await this.api.prepareRecordingUI({
        sourceId: this.sourceId,
        sourceType: this.captureMode,
        region: this.region,
        fps: this.fps,
        status: 'countdown',
        micMuted: this.micMuted,
        cameraEnabled: this.cameraEnabled,
        cameraVisible: opts.cameraVisible !== false,
        cameraDeviceId: opts.cameraDeviceId || '',
        enableInputMonitor: this.clickHighlight || this.keystrokeOverlay
      });

      // Acquire screen/window video + optional computer audio
      let screenStream = null;
      if (opts.computerAudio) {
        const sysRes = await this.acquireSystemAudio(this.sourceId);
        if (sysRes.notice) {
          this.onNotice(sysRes.notice);
          if (sysRes.mode === 'unavailable') {
            this.onAudioWarning(sysRes.notice);
          }
        }
        if (sysRes.stream && sysRes.hasVideo) {
          screenStream = sysRes.stream;
          this.sysAudioStream = sysRes.stream;
        } else if (sysRes.stream) {
          this.sysAudioStream = sysRes.stream;
        }
      }

      if (!screenStream) {
        screenStream = await this.acquireDesktopVideo(this.sourceId);
      }
      this.screenStream = screenStream;

      // Acquire optional camera stream for canvas compositing
      if (this.cameraEnabled) {
        try {
          this.camStream = await navigator.mediaDevices.getUserMedia({
            video: opts.cameraDeviceId
              ? { deviceId: { exact: opts.cameraDeviceId }, width: { ideal: 640 }, height: { ideal: 640 } }
              : { width: { ideal: 640 }, height: { ideal: 640 } },
            audio: false
          });
        } catch {
          this.camStream = null;
          this.cameraEnabled = false;
          this.onNotice('Camera unavailable — continuing screen-only recording.');
        }
      }

      // Acquire optional microphone stream
      if (opts.micEnabled) {
        try {
          this.micStream = await navigator.mediaDevices.getUserMedia({
            audio: opts.micDeviceId
              ? {
                  deviceId: { exact: opts.micDeviceId },
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true
                }
              : {
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true
                },
            video: false
          });
        } catch {
          this.micStream = null;
          this.onNotice('Microphone unavailable — continuing without mic audio.');
        }
      }

      if (opts.countdown) {
        await this.api.runCountdown(3);
      }

      await this._beginMediaCapture();
    }

    async _beginMediaCapture() {
      // Set up hidden video elements for compositor
      this.screenVideo = document.createElement('video');
      this.screenVideo.muted = true;
      this.screenVideo.playsInline = true;
      this.screenVideo.srcObject = this.screenStream;
      await this.screenVideo.play();

      const rawW = this.screenVideo.videoWidth || 1280;
      const rawH = this.screenVideo.videoHeight || 720;
      let targetW = rawW;
      let targetH = rawH;

      if (this.captureMode === 'region' && this.region && this.region.width > 0 && this.region.height > 0) {
        const db = this.displayBounds || { x: 0, y: 0, width: rawW, height: rawH };
        const scaleX = rawW / Math.max(1, db.width);
        const scaleY = rawH / Math.max(1, db.height);
        const relX = Math.max(0, this.region.x - db.x);
        const relY = Math.max(0, this.region.y - db.y);
        const sx = Math.max(0, Math.min(rawW - 16, Math.round(relX * scaleX)));
        const sy = Math.max(0, Math.min(rawH - 16, Math.round(relY * scaleY)));
        const sw = Math.max(16, Math.min(rawW - sx, Math.round(this.region.width * scaleX)));
        const sh = Math.max(16, Math.min(rawH - sy, Math.round(this.region.height * scaleY)));
        this.cropRect = { sx, sy, sw, sh };
        targetW = sw;
        targetH = sh;
      } else {
        this.cropRect = null;
      }

      const maxH = this.quality === '720p' ? 720 : 1080;
      const maxW = this.quality === '720p' ? 1280 : 1920;
      const scale = Math.min(1, maxW / targetW, maxH / targetH);
      const canvasW = Math.max(320, (Math.round(targetW * scale) & ~1));
      const canvasH = Math.max(240, (Math.round(targetH * scale) & ~1));

      this.canvas = document.createElement('canvas');
      this.canvas.width = canvasW;
      this.canvas.height = canvasH;
      this.ctx = this.canvas.getContext('2d', { alpha: false });

      if (this.camStream) {
        this.camVideo = document.createElement('video');
        this.camVideo.muted = true;
        this.camVideo.playsInline = true;
        this.camVideo.srcObject = this.camStream;
        await this.camVideo.play().catch(() => {});
      }

      // Build mixed audio destination (guarantees continuous stereo audio track)
      this.audioCtx = new AudioContext({ sampleRate: 48000 });
      this.destNode = this.audioCtx.createMediaStreamDestination();

      // Silent oscillator at 0 gain keeps AudioContext stream active even if muted/no mic
      const keepAliveOsc = this.audioCtx.createOscillator();
      const keepAliveGain = this.audioCtx.createGain();
      keepAliveGain.gain.value = 0;
      keepAliveOsc.connect(keepAliveGain);
      keepAliveGain.connect(this.destNode);
      keepAliveOsc.start();

      if (this.micStream && this.micStream.getAudioTracks().length > 0) {
        const micSource = this.audioCtx.createMediaStreamSource(this.micStream);
        this.micGain = this.audioCtx.createGain();
        this.micGain.gain.value = this.micMuted ? 0 : 1;
        micSource.connect(this.micGain);
        this.micGain.connect(this.destNode);
      }

      if (this.sysAudioStream && this.sysAudioStream.getAudioTracks().length > 0) {
        const sysOnly = new MediaStream(this.sysAudioStream.getAudioTracks());
        const sysSource = this.audioCtx.createMediaStreamSource(sysOnly);
        this.sysGain = this.audioCtx.createGain();
        this.sysGain.gain.value = 1;
        sysSource.connect(this.sysGain);
        this.sysGain.connect(this.destNode);
      }

      // Create crash-safe temp session
      const tempInfo = await this.api.initTempSession({
        caseId: this.caseId,
        sourceName: this.sourceName,
        sourceTitle: this.sourceName,
        quality: this.quality,
        chapters: []
      });
      this.sessionId = tempInfo.sessionId;

      // Start unthrottled compositor worker at configured fps (30 or 60)
      this.worker = new Worker('timer-worker.js');
      this.worker.onmessage = () => this._drawCompositeFrame();
      this.worker.postMessage({ cmd: 'start', fps: this.fps });
      this._drawCompositeFrame();

      const canvasStream = this.canvas.captureStream(this.fps);
      const combinedStream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...this.destNode.stream.getAudioTracks()
      ]);

      const mimeCandidates = [
        'video/webm;codecs=h264,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm'
      ];
      const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

      this.mediaRecorder = new MediaRecorder(combinedStream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: this.quality === '720p' ? 2_500_000 : 5_000_000,
        audioBitsPerSecond: 160_000
      });

      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0 && this.sessionId) {
          const sid = this.sessionId;
          this.chunkQueue = this.chunkQueue.then(async () => {
            const buf = await ev.data.arrayBuffer();
            await this.api.appendTempChunk(sid, new Uint8Array(buf));
          });
        }
      };

      // Handle capture track ending unexpectedly (e.g. display disconnected or window closed)
      const screenVTrack = this.screenStream.getVideoTracks()[0];
      if (screenVTrack) {
        screenVTrack.onended = () => {
          if (this.state === 'recording' || this.state === 'paused') {
            this.onNotice('Captured window or display closed — saving recording gracefully.');
            if (this.onAutoStop) this.onAutoStop();
            else this.stop();
          }
        };
      }

      if (this.cgWindowId) {
        this.windowPollInterval = setInterval(async () => {
          if (this.state !== 'recording' && this.state !== 'paused') return;
          const info = await this.api.getWindowInfo(this.cgWindowId);
          if (!info || !info.exists) {
            this.onNotice('Recorded window closed — saving captured video.');
            if (this.onAutoStop) this.onAutoStop();
            else this.stop();
          } else {
            this.windowBounds = info;
            if (info.ownerName || info.title) {
              this.sourceName = [info.ownerName, info.title].filter(Boolean).join(' — ');
            }
          }
        }, 900);
      }

      this.mediaRecorder.start(1000);
      this.lastTickAt = Date.now();
      this._setState('recording');

      this.timerInterval = setInterval(() => {
        if (this.state === 'recording') {
          const now = Date.now();
          this.elapsedMs += now - this.lastTickAt;
          this.lastTickAt = now;
          const sec = Math.floor(this.elapsedMs / 1000);
          this.onElapsed(sec);
          this.api.setRecordingState({
            status: 'recording',
            elapsedSec: sec,
            micMuted: this.micMuted,
            cameraEnabled: this.cameraEnabled,
            cameraVisible: this.bubbleGeometry.visible
          });
        }
      }, 250);
    }

    _drawCompositeFrame() {
      if (!this.ctx || !this.canvas || !this.screenVideo) return;
      if (this.state === 'paused') return;

      const W = this.canvas.width;
      const H = this.canvas.height;
      const ctx = this.ctx;

      // Graphite background letterbox if window aspect ratio changes mid-recording
      ctx.fillStyle = '#0F1115';
      ctx.fillRect(0, 0, W, H);

      const vw = this.cropRect ? this.cropRect.sw : (this.screenVideo.videoWidth || W);
      const vh = this.cropRect ? this.cropRect.sh : (this.screenVideo.videoHeight || H);
      const fit = Math.min(W / vw, H / vh);
      const drawW = vw * fit;
      const drawH = vh * fit;
      const drawX = (W - drawW) / 2;
      const drawY = (H - drawH) / 2;

      if (this.screenVideo.readyState >= 2) {
        if (this.cropRect) {
          ctx.drawImage(
            this.screenVideo,
            this.cropRect.sx,
            this.cropRect.sy,
            this.cropRect.sw,
            this.cropRect.sh,
            drawX,
            drawY,
            drawW,
            drawH
          );
        } else {
          ctx.drawImage(this.screenVideo, drawX, drawY, drawW, drawH);
        }
      }

      const now = performance.now();

      // Click-highlight rings
      if (this.clickHighlight && this.clickEffects.length > 0) {
        this.clickEffects = this.clickEffects.filter((c) => now - c.startedAt < c.durationMs);
        const refBounds =
          this.captureMode === 'region' && this.region && this.region.width > 0
            ? this.region
            : this.captureMode === 'window' && this.windowBounds && this.windowBounds.width > 0
              ? this.windowBounds
              : this.displayBounds;

        for (const c of this.clickEffects) {
          const relX = (c.x - refBounds.x) / refBounds.width;
          const relY = (c.y - refBounds.y) / refBounds.height;
          if (relX < 0 || relX > 1 || relY < 0 || relY > 1) continue;

          const px = drawX + relX * drawW;
          const py = drawY + relY * drawH;
          const p = (now - c.startedAt) / c.durationMs;
          const radius = 10 + p * 26;
          const alpha = Math.max(0, 1 - p);

          ctx.save();
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(229, 175, 54, ${alpha.toFixed(2)})`;
          ctx.lineWidth = 4;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(px, py, radius * 0.65, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(236, 238, 242, ${(alpha * 0.9).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Circular Camera Bubble composited into the saved video
      if (this.cameraEnabled && this.bubbleGeometry.visible && this.camVideo && this.camVideo.readyState >= 2) {
        const db = this.bubbleGeometry.displayBounds || this.displayBounds;
        const bxCenter = this.bubbleGeometry.x + this.bubbleGeometry.width / 2;
        const byCenter = this.bubbleGeometry.y + this.bubbleGeometry.height / 2;

        const normX = Math.max(0.08, Math.min(0.92, (bxCenter - db.x) / Math.max(1, db.width)));
        const normY = Math.max(0.08, Math.min(0.92, (byCenter - db.y) / Math.max(1, db.height)));

        const bubbleDiameter = Math.max(
          72,
          Math.round((this.bubbleGeometry.pxSize / Math.max(720, db.height)) * H)
        );
        const r = bubbleDiameter / 2;
        const cx = Math.max(r + 12, Math.min(W - r - 12, normX * W));
        const cy = Math.max(r + 12, Math.min(H - r - 12, normY * H));

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();

        const cw = this.camVideo.videoWidth || 640;
        const ch = this.camVideo.videoHeight || 480;
        const side = Math.min(cw, ch);
        const sx = (cw - side) / 2;
        const sy = (ch - side) / 2;

        if (this.bubbleGeometry.mirrored) {
          ctx.translate(cx + r, cy - r);
          ctx.scale(-1, 1);
          ctx.drawImage(this.camVideo, sx, sy, side, side, 0, 0, bubbleDiameter, bubbleDiameter);
        } else {
          ctx.drawImage(this.camVideo, sx, sy, side, side, cx - r, cy - r, bubbleDiameter, bubbleDiameter);
        }
        ctx.restore();

        // Console instrument blue camera bezel
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = '#76B2F5';
        ctx.lineWidth = Math.max(3, Math.round(bubbleDiameter * 0.032));
        ctx.stroke();
        ctx.restore();
      }

      // Keystroke overlay pill
      if (this.keystrokeOverlay && this.keyEffects.length > 0) {
        this.keyEffects = this.keyEffects.filter((k) => now - k.startedAt < k.durationMs);
        if (this.keyEffects.length > 0) {
          const text = this.keyEffects.map((k) => k.label).join('  ');
          ctx.save();
          ctx.font = '600 18px -apple-system, BlinkMacSystemFont, sans-serif';
          const tw = ctx.measureText(text).width;
          const padX = 16;
          const boxW = tw + padX * 2;
          const boxH = 34;
          const bx = (W - boxW) / 2;
          const by = H - 54;

          ctx.fillStyle = 'rgba(22, 25, 31, 0.92)';
          ctx.strokeStyle = '#5E6778';
          ctx.lineWidth = 1.5;
          this._roundRect(ctx, bx, by, boxW, boxH, 10);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#ECEEF2';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'center';
          ctx.fillText(text, W / 2, by + boxH / 2 + 1);
          ctx.restore();
        }
      }
    }

    _roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    togglePause() {
      if (!this.mediaRecorder) return;
      if (this.state === 'recording') {
        const now = Date.now();
        this.elapsedMs += now - this.lastTickAt;
        this.mediaRecorder.pause();
        this._setState('paused');
      } else if (this.state === 'paused') {
        this.lastTickAt = Date.now();
        this.mediaRecorder.resume();
        this._setState('recording');
      }
    }

    toggleMicMute() {
      this.micMuted = !this.micMuted;
      if (this.micGain && this.audioCtx) {
        this.micGain.gain.setValueAtTime(this.micMuted ? 0 : 1, this.audioCtx.currentTime);
      }
      this.api.setRecordingState({ micMuted: this.micMuted });
      return this.micMuted;
    }

    async toggleCamera(opts = {}) {
      if (this.state !== 'recording' && this.state !== 'paused') return false;
      const shouldShow = !(this.cameraEnabled && this.bubbleGeometry.visible);
      return this.setCameraEnabled(shouldShow, opts);
    }

    async setCameraEnabled(enabled, opts = {}) {
      if (this.state !== 'recording' && this.state !== 'paused') return false;
      const deviceId = opts.cameraDeviceId || this.cameraDeviceId;
      if (deviceId) this.cameraDeviceId = deviceId;

      if (!enabled) {
        this.bubbleGeometry.visible = false;
        await this.api.updateBubbleConfig({ visible: false });
        this.api.setRecordingState({
          cameraEnabled: this.cameraEnabled,
          cameraVisible: false
        });
        return false;
      }

      if (!this.camStream || !this.camVideo) {
        try {
          this.camStream = await navigator.mediaDevices.getUserMedia({
            video: deviceId
              ? { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 640 } }
              : { width: { ideal: 640 }, height: { ideal: 640 } },
            audio: false
          });
          this.camVideo = document.createElement('video');
          this.camVideo.muted = true;
          this.camVideo.playsInline = true;
          this.camVideo.srcObject = this.camStream;
          await this.camVideo.play().catch(() => {});
        } catch {
          this.camStream = null;
          this.camVideo = null;
          this.onNotice('Camera unavailable — continuing screen-only recording.');
          return false;
        }
      }

      this.cameraEnabled = true;
      this.bubbleGeometry.visible = true;
      await this.api.updateBubbleConfig({
        visible: true,
        previewActive: false,
        deviceId: this.cameraDeviceId
      });
      await this.api.setBubbleStreamActive(true);
      this.api.setRecordingState({
        cameraEnabled: true,
        cameraVisible: true
      });
      return true;
    }

    addChapterMarker(customTitle) {
      if (this.state !== 'recording' && this.state !== 'paused') return null;
      const timeSec = Number((this.elapsedMs / 1000).toFixed(2));
      const idx = this.chapters.length + 1;
      const marker = {
        timeSec,
        title: customTitle || `Chapter ${idx}`
      };
      this.chapters.push(marker);
      this.onChaptersChange([...this.chapters]);
      return marker;
    }

    async stop() {
      if (this.state !== 'recording' && this.state !== 'paused') {
        return null;
      }
      if (this.state === 'recording') {
        this.elapsedMs += Date.now() - this.lastTickAt;
      }
      const durationHintSec = Number((this.elapsedMs / 1000).toFixed(2));
      this._setState('finalizing');

      if (this.timerInterval) {
        clearInterval(this.timerInterval);
        this.timerInterval = null;
      }
      if (this.windowPollInterval) {
        clearInterval(this.windowPollInterval);
        this.windowPollInterval = null;
      }
      if (this.worker) {
        this.worker.postMessage({ cmd: 'stop' });
        this.worker.terminate();
        this.worker = null;
      }

      await new Promise((resolve) => {
        if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
          return resolve();
        }
        this.mediaRecorder.onstop = () => resolve();
        this.mediaRecorder.stop();
      });

      // Flush final MediaRecorder chunks to disk before finalizing with ffmpeg
      await this.chunkQueue;
      this._cleanupStreams();

      const entry = await this.api.finalizeTempSession({
        sessionId: this.sessionId,
        caseId: this.caseId,
        sourceName: this.sourceName,
        sourceTitle: this.sourceName,
        quality: this.quality,
        chapters: this.chapters,
        durationHintSec
      });

      this.sessionId = null;
      this._setState('idle');
      return entry;
    }

    _cleanupStreams() {
      [this.screenStream, this.camStream, this.micStream, this.sysAudioStream].forEach((s) => {
        if (s) {
          s.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // ignore
            }
          });
        }
      });
      this.screenStream = null;
      this.camStream = null;
      this.micStream = null;
      this.sysAudioStream = null;

      if (this.audioCtx) {
        try {
          this.audioCtx.close();
        } catch {
          // ignore
        }
        this.audioCtx = null;
      }
      this.micGain = null;
      this.sysGain = null;
      this.destNode = null;
      this.mediaRecorder = null;
      this.screenVideo = null;
      this.camVideo = null;
      this.canvas = null;
      this.ctx = null;
    }

    _setState(next) {
      this.state = next;
      this.api.setRecordingState({
        status: next,
        elapsedSec: Math.floor(this.elapsedMs / 1000),
        micMuted: this.micMuted,
        cameraEnabled: this.cameraEnabled,
        cameraVisible: this.bubbleGeometry.visible
      });
      this.onStateChange(next);
    }
  }

  global.RecorderEngine = RecorderEngine;
})(window);
