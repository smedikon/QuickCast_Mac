const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

function resolveFfmpegPath() {
  if (process.resourcesPath) {
    const prodPath = path.join(process.resourcesPath, 'bin', 'ffmpeg');
    if (fs.existsSync(prodPath)) {
      return prodPath;
    }
  }
  const archPath = path.resolve(__dirname, '..', '..', 'build', 'bin', process.arch, 'ffmpeg');
  if (fs.existsSync(archPath)) {
    return archPath;
  }
  try {
    const staticBin = require('ffmpeg-static');
    if (staticBin && fs.existsSync(staticBin)) {
      return staticBin;
    }
  } catch {
    // ignore
  }
  throw new Error('Bundled ffmpeg binary could not be found.');
}

let videoToolboxProbeCache = null;

async function canUseVideoToolbox() {
  if (process.platform !== 'darwin' || process.env.QUICKCAST_FORCE_SW_ENCODE === '1') {
    return false;
  }
  if (videoToolboxProbeCache !== null) {
    return videoToolboxProbeCache;
  }
  try {
    await runFfmpeg([
      '-y',
      '-hide_banner',
      '-f',
      'lavfi',
      '-i',
      'color=c=black:s=160x90:r=30:d=0.04',
      '-c:v',
      'h264_videotoolbox',
      '-b:v',
      '1000k',
      '-allow_sw',
      '1',
      '-pix_fmt',
      'yuv420p',
      '-f',
      'null',
      '-'
    ]);
    videoToolboxProbeCache = true;
  } catch {
    videoToolboxProbeCache = false;
  }
  return videoToolboxProbeCache;
}

function getStandardH264Args(maxH, useVideoToolbox, fps = 30) {
  const targetFps = Number(fps) === 60 ? '60' : '30';
  if (useVideoToolbox) {
    const kbps = maxH <= 720 ? 3200 : 6000;
    return [
      '-c:v',
      'h264_videotoolbox',
      '-b:v',
      `${kbps}k`,
      '-maxrate',
      `${Math.round(kbps * 1.5)}k`,
      '-bufsize',
      `${kbps * 2}k`,
      '-allow_sw',
      '1',
      '-pix_fmt',
      'yuv420p',
      '-r',
      targetFps,
      '-tag:v',
      'avc1'
    ];
  }
  return [
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-r',
    targetFps,
    '-tag:v',
    'avc1'
  ];
}

const THUMBNAIL_VF =
  'scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2:color=#090B0E';

function createAbortError(message = 'Operation cancelled.') {
  const err = new Error(message);
  err.name = 'AbortError';
  err.cancelled = true;
  return err;
}

function runFfmpeg(args, { durationSec = 0, onProgress = null, signal = null } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      return reject(createAbortError('Export cancelled.'));
    }

    const ffmpeg = resolveFfmpegPath();
    const proc = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let stdout = '';
    let settled = false;
    let killTimer = null;

    const cleanup = () => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      killTimer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 1000);
      cleanup();
      reject(createAbortError('Export cancelled.'));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    proc.stdout.on('data', (chunk) => {
      const txt = chunk.toString('utf8');
      stdout += txt;
      if (onProgress && durationSec > 0) {
        const match = txt.match(/out_time_us=(\d+)/);
        if (match) {
          const outSec = Number(match[1]) / 1_000_000;
          const pct = Math.max(0, Math.min(99, Math.round((outSec / durationSec) * 100)));
          onProgress(pct);
        }
      }
    });

    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (code === 0) {
        if (onProgress) onProgress(100);
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-1200)}`));
      }
    });
  });
}

function parseProbeOutput(stderr) {
  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  let durationSec = 0;
  if (durMatch) {
    durationSec =
      Number(durMatch[1]) * 3600 +
      Number(durMatch[2]) * 60 +
      Number(durMatch[3]);
  }

  const videoMatch = stderr.match(/Stream #0:\d+[^\n]*Video:\s*([^\n]+)/);
  let width = 0;
  let height = 0;
  let videoCodec = '';
  if (videoMatch) {
    const vline = videoMatch[1];
    videoCodec = vline.split(/[\s,(]/)[0].trim();
    const resMatch = vline.match(/\b(\d{2,5})x(\d{2,5})\b/);
    if (resMatch) {
      width = Number(resMatch[1]);
      height = Number(resMatch[2]);
    }
  }

  const audioMatch = stderr.match(/Stream #0:\d+[^\n]*Audio:\s*([^\n]+)/);
  const hasAudio = Boolean(audioMatch);
  const audioCodec = audioMatch ? audioMatch[1].split(/[\s,(]/)[0].trim() : '';

  const chapters = [];
  const chapRegex = /Chapter #0:\d+: start ([\d.]+), end ([\d.]+)[\s\S]*?title\s*:\s*([^\r\n]+)/g;
  let cm;
  while ((cm = chapRegex.exec(stderr)) !== null) {
    chapters.push({
      timeSec: Number(cm[1]),
      title: cm[3].trim()
    });
  }

  return {
    durationSec,
    width,
    height,
    videoCodec,
    hasAudio,
    audioCodec,
    chapters
  };
}

function probeMedia(filePath) {
  return new Promise((resolve, reject) => {
    const ffmpeg = resolveFfmpegPath();
    const proc = spawn(ffmpeg, ['-hide_banner', '-i', filePath], {
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stderr = '';
    proc.stderr.on('data', (c) => {
      stderr += c.toString('utf8');
    });
    proc.on('error', reject);
    proc.on('close', () => {
      const info = parseProbeOutput(stderr);
      if (info.width === 0 && info.durationSec === 0) {
        return reject(new Error(`Could not probe media file: ${stderr.slice(-600)}`));
      }
      resolve(info);
    });
  });
}

function buildFFMetadataFile(chapters, totalDurationSec) {
  const lines = [';FFMETADATA1'];
  const sorted = [...(chapters || [])]
    .filter((c) => Number.isFinite(c.timeSec) && c.timeSec >= 0)
    .sort((a, b) => a.timeSec - b.timeSec);

  for (let i = 0; i < sorted.length; i += 1) {
    const startMs = Math.round(sorted[i].timeSec * 1000);
    const nextSec =
      i + 1 < sorted.length
        ? sorted[i + 1].timeSec
        : Math.max(sorted[i].timeSec + 0.5, totalDurationSec || sorted[i].timeSec + 1);
    const endMs = Math.max(startMs + 100, Math.round(nextSec * 1000));
    const escapedTitle = String(sorted[i].title || `Chapter ${i + 1}`)
      .replace(/\\/g, '\\\\')
      .replace(/=/g, '\\=')
      .replace(/;/g, '\\;')
      .replace(/#/g, '\\#')
      .replace(/\n/g, ' ');

    lines.push('[CHAPTER]');
    lines.push('TIMEBASE=1/1000');
    lines.push(`START=${startMs}`);
    lines.push(`END=${endMs}`);
    lines.push(`title=${escapedTitle}`);
  }

  const metaPath = path.join(os.tmpdir(), `qc-meta-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(metaPath, lines.join('\n') + '\n', 'utf8');
  return metaPath;
}

async function finalizeRecording({
  webmPath,
  mp4Path,
  chapters = [],
  quality = '1080p',
  fps = 30,
  encoderMode = 'auto',
  onProgress = null
}) {
  // Probe first (if webm has no duration header yet, ffmpeg still decodes it fine)
  let info = { durationSec: 0, hasAudio: true };
  try {
    info = await probeMedia(webmPath);
  } catch {
    // WebM recorded with MediaRecorder may still finalize cleanly even if probe sees 0 duration
  }

  const maxH = quality === '720p' ? 720 : 1080;
  // Scale only if larger than target, and ensure even width/height for yuv420p H.264
  const vf = `scale='min(iw,trunc(iw*min(1,${maxH}/ih)/2)*2)':'min(ih,trunc(ih*min(1,${maxH}/ih)/2)*2)':flags=lanczos,scale=trunc(iw/2)*2:trunc(ih/2)*2`;

  const buildFinalizeArgs = (useVT) => {
    const args = ['-y', '-hide_banner', '-fflags', '+genpts', '-i', webmPath];
    if (metaPath) {
      args.push('-i', metaPath, '-map_metadata', '1');
    }
    args.push('-map', '0:v:0');
    if (info.hasAudio) {
      args.push('-map', '0:a:0');
    } else {
      // Generate silent audio track so editing/concat always works uniformly
      args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-shortest');
    }
    args.push(
      '-vf',
      vf,
      ...getStandardH264Args(maxH, useVT, fps),
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      '-progress',
      'pipe:1',
      mp4Path
    );
    return args;
  };

  let metaPath = null;
  if (chapters && chapters.length > 0) {
    metaPath = buildFFMetadataFile(chapters, info.durationSec);
  }

  try {
    const useVT = encoderMode === 'cpu' ? false : await canUseVideoToolbox();
    try {
      await runFfmpeg(buildFinalizeArgs(useVT), { durationSec: info.durationSec, onProgress });
    } catch (err) {
      if (!useVT) throw err;
      await runFfmpeg(buildFinalizeArgs(false), { durationSec: info.durationSec, onProgress });
    }
  } finally {
    if (metaPath && fs.existsSync(metaPath)) {
      fs.unlinkSync(metaPath);
    }
  }

  return probeMedia(mp4Path);
}

async function generateThumbnail(videoPath, thumbPath) {
  const runAt = (ssArgs) =>
    runFfmpeg([
      '-y',
      '-hide_banner',
      ...ssArgs,
      '-i',
      videoPath,
      '-vframes',
      '1',
      '-vf',
      THUMBNAIL_VF,
      '-q:v',
      '4',
      thumbPath
    ]);

  await runAt(['-ss', '0.5']).catch(() => {});
  if (!fs.existsSync(thumbPath) || fs.statSync(thumbPath).size === 0) {
    // Fallback to frame 0 for ultra-short videos
    await runAt([]);
  }
  return thumbPath;
}

async function getWaveform(filePath, buckets = 160) {
  const count = Math.max(1, Math.min(2000, Math.floor(Number(buckets) || 160)));
  if (!filePath || !fs.existsSync(filePath)) {
    return new Array(count).fill(0);
  }
  const ffmpeg = resolveFfmpegPath();
  const pcmBuf = await new Promise((resolve) => {
    const proc = spawn(
      ffmpeg,
      ['-v', 'error', '-i', filePath, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'],
      { windowsHide: true }
    );
    const chunks = [];
    proc.stdout.on('data', (d) => chunks.push(d));
    proc.on('error', () => resolve(Buffer.alloc(0)));
    proc.on('close', () => resolve(Buffer.concat(chunks)));
  });

  const totalSamples = Math.floor(pcmBuf.length / 2);
  if (totalSamples === 0) {
    return new Array(count).fill(0);
  }

  const rawPeaks = new Array(count).fill(0);
  let maxPeak = 0;
  for (let b = 0; b < count; b += 1) {
    const start = Math.floor((b * totalSamples) / count);
    const end = Math.max(start + 1, Math.floor(((b + 1) * totalSamples) / count));
    let peak = 0;
    for (let i = start; i < end && i < totalSamples; i += 1) {
      const val = Math.abs(pcmBuf.readInt16LE(i * 2)) / 32768;
      if (val > peak) peak = val;
    }
    rawPeaks[b] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  if (maxPeak <= 0.002) {
    return new Array(count).fill(0);
  }
  return rawPeaks.map((v) => Math.min(1, Math.round((v / maxPeak) * 1000) / 1000));
}

async function detectSilences({ inputPath, thresholdSec = 1.5, noiseDb = -35 }) {
  const ffmpeg = resolveFfmpegPath();
  return new Promise((resolve, reject) => {
    const proc = spawn(
      ffmpeg,
      [
        '-hide_banner',
        '-i',
        inputPath,
        '-af',
        `silencedetect=noise=${noiseDb}dB:d=${Number(thresholdSec).toFixed(2)}`,
        '-f',
        'null',
        '-'
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let stderr = '';
    proc.stderr.on('data', (c) => {
      stderr += c.toString('utf8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0 && !stderr.includes('Duration:')) {
        return reject(new Error(`Silence detection failed: ${stderr.slice(-500)}`));
      }
      const info = parseProbeOutput(stderr);
      const silences = [];
      let currentStart = null;
      const lines = stderr.split(/\r?\n/);
      for (const line of lines) {
        const startM = line.match(/silence_start:\s*([\d.]+)/);
        if (startM) {
          currentStart = Number(startM[1]);
          continue;
        }
        const endM = line.match(/silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/);
        if (endM) {
          const end = Number(endM[1]);
          const duration = Number(endM[2]);
          const start = currentStart !== null ? currentStart : Math.max(0, end - duration);
          silences.push({ start, end, duration });
          currentStart = null;
        }
      }
      if (currentStart !== null && info.durationSec > currentStart + Number(thresholdSec)) {
        silences.push({
          start: currentStart,
          end: info.durationSec,
          duration: Number((info.durationSec - currentStart).toFixed(3))
        });
      }
      resolve(silences);
    });
  });
}

function computeKeptIntervals(trimStart, trimEnd, cuts = []) {
  const start = Math.max(0, Number(trimStart) || 0);
  const end = Math.max(start, Number(trimEnd) || 0);
  if (end - start <= 0.05) {
    return [];
  }

  // Normalize and merge overlapping cuts clipped to [start, end]
  const sortedCuts = cuts
    .map((c) => ({
      start: Math.max(start, Math.min(end, Number(c.start))),
      end: Math.max(start, Math.min(end, Number(c.end)))
    }))
    .filter((c) => c.end - c.start > 0.05)
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const c of sortedCuts) {
    if (merged.length === 0 || c.start > merged[merged.length - 1].end) {
      merged.push({ ...c });
    } else {
      merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, c.end);
    }
  }

  const kept = [];
  let cursor = start;
  for (const c of merged) {
    if (c.start - cursor > 0.05) {
      kept.push({ start: cursor, end: c.start });
    }
    cursor = Math.max(cursor, c.end);
  }
  if (end - cursor > 0.05) {
    kept.push({ start: cursor, end });
  }
  return kept;
}

function mapTimeToEditedTimeline(origSec, keptIntervals) {
  let offset = 0;
  for (const seg of keptIntervals) {
    if (origSec < seg.start) {
      return null;
    }
    if (origSec <= seg.end) {
      return offset + (origSec - seg.start);
    }
    offset += seg.end - seg.start;
  }
  return null;
}

function remapChaptersForExport(chapters, keptIntervals) {
  const mapped = [];
  for (const ch of chapters || []) {
    const newT = mapTimeToEditedTimeline(ch.timeSec, keptIntervals);
    if (newT !== null) {
      mapped.push({ timeSec: Number(newT.toFixed(3)), title: ch.title });
    }
  }
  return mapped;
}

function buildBlurChain(blurs, videoW, videoH, startLabel = '[0:v]') {
  const validBlurs = (blurs || []).filter(
    (b) => Number.isFinite(b.start) && Number.isFinite(b.end) && b.end > b.start && b.w > 0 && b.h > 0
  );
  if (validBlurs.length === 0) {
    return { filters: [], outputLabel: startLabel };
  }

  const filters = [];
  let prev = startLabel;

  validBlurs.forEach((b, idx) => {
    const px = Math.max(0, Math.min(videoW - 4, Math.round(b.x * videoW)));
    const py = Math.max(0, Math.min(videoH - 4, Math.round(b.y * videoH)));
    const pw = Math.max(4, Math.min(videoW - px, Math.round(b.w * videoW)));
    const ph = Math.max(4, Math.min(videoH - py, Math.round(b.h * videoH)));

    const blurRadius = Math.max(4, Math.min(20, Math.floor(Math.min(pw, ph) / 4)));
    const splitA = `[bv_a_${idx}]`;
    const splitB = `[bv_b_${idx}]`;
    const blurred = `[bv_blur_${idx}]`;
    const out = `[bv_out_${idx}]`;

    filters.push(`${prev}split=2${splitA}${splitB}`);
    filters.push(`${splitB}crop=${pw}:${ph}:${px}:${py},boxblur=${blurRadius}:2${blurred}`);
    filters.push(
      `${splitA}${blurred}overlay=${px}:${py}:enable='between(t,${b.start.toFixed(3)},${b.end.toFixed(3)})'${out}`
    );
    prev = out;
  });

  return { filters, outputLabel: prev };
}

async function exportEditedVideo({
  inputPath,
  outputPath,
  trimStart = 0,
  trimEnd,
  cuts = [],
  blurs = [],
  chapters = [],
  preset = 'standard', // 'standard' | 'sharepoint' (legacy alias) | 'email'
  fps = 30,
  encoderMode = 'auto',
  onProgress = null,
  signal = null
}) {
  if (signal && signal.aborted) {
    if (outputPath && fs.existsSync(outputPath)) {
      try { fs.unlinkSync(outputPath); } catch {}
    }
    throw createAbortError('Export cancelled.');
  }
  const probe = await probeMedia(inputPath);
  const effectiveEnd = trimEnd !== undefined && trimEnd !== null ? Math.min(probe.durationSec, trimEnd) : probe.durationSec;
  const kept = computeKeptIntervals(trimStart, effectiveEnd, cuts);
  if (kept.length === 0) {
    throw new Error('No video duration left after trim and cuts.');
  }

  const keptDuration = kept.reduce((acc, s) => acc + (s.end - s.start), 0);
  const remappedChapters = remapChaptersForExport(chapters, kept);
  const isStandardPreset = preset === 'standard' || preset === 'sharepoint';
  const hasBlurs = Array.isArray(blurs) && blurs.length > 0;
  const isEndOnlyTrim =
    kept.length === 1 &&
    kept[0].start < 0.05 &&
    !hasBlurs &&
    isStandardPreset &&
    remappedChapters.length === 0;

  let warning = null;
  let metaPath = null;

  try {
    // Fast stream-copy path when only trimming the tail for Standard 1080p MP4
    if (isEndOnlyTrim && probe.videoCodec === 'h264') {
      const args = [
        '-y',
        '-hide_banner',
        '-i',
        inputPath,
        '-t',
        kept[0].end.toFixed(3),
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        '-progress',
        'pipe:1',
        outputPath
      ];
      await runFfmpeg(args, { durationSec: keptDuration, onProgress, signal });
      const outStat = fs.statSync(outputPath);
      return { outputPath, durationSec: keptDuration, sizeBytes: outStat.size, warning, usedStreamCopy: true };
    }

    // Build filter_complex: apply blurs in original timeline first, then trim/cut/concat, then scale
    const { filters: blurFilters, outputLabel: blurredV } = buildBlurChain(
      blurs,
      probe.width,
      probe.height,
      '[0:v]'
    );

    const segFilters = [...blurFilters];
    const vCount = kept.length;
    const vLabels = [];
    const aLabels = [];

    if (vCount === 1) {
      const s = kept[0];
      segFilters.push(`${blurredV}trim=start=${s.start.toFixed(3)}:end=${s.end.toFixed(3)},setpts=PTS-STARTPTS[vcat]`);
      if (probe.hasAudio) {
        segFilters.push(`[0:a]atrim=start=${s.start.toFixed(3)}:end=${s.end.toFixed(3)},asetpts=PTS-STARTPTS[acat]`);
      }
    } else {
      const vSplits = kept.map((_, idx) => `[vs_${idx}]`).join('');
      segFilters.push(`${blurredV}split=${vCount}${vSplits}`);
      if (probe.hasAudio) {
        const aSplits = kept.map((_, idx) => `[as_${idx}]`).join('');
        segFilters.push(`[0:a]asplit=${vCount}${aSplits}`);
      }
      kept.forEach((s, idx) => {
        const vl = `[vc_${idx}]`;
        segFilters.push(`[vs_${idx}]trim=start=${s.start.toFixed(3)}:end=${s.end.toFixed(3)},setpts=PTS-STARTPTS${vl}`);
        vLabels.push(vl);
        if (probe.hasAudio) {
          const al = `[ac_${idx}]`;
          segFilters.push(`[as_${idx}]atrim=start=${s.start.toFixed(3)}:end=${s.end.toFixed(3)},asetpts=PTS-STARTPTS${al}`);
          aLabels.push(al);
        }
      });

      if (probe.hasAudio) {
        const pairs = kept.map((_, idx) => `${vLabels[idx]}${aLabels[idx]}`).join('');
        segFilters.push(`${pairs}concat=n=${vCount}:v=1:a=1[vcat][acat]`);
      } else {
        segFilters.push(`${vLabels.join('')}concat=n=${vCount}:v=1:a=0[vcat]`);
      }
    }

    const targetMaxH = preset === 'email' ? 720 : 1080;
    segFilters.push(
      `[vcat]scale='min(iw,trunc(iw*min(1,${targetMaxH}/ih)/2)*2)':'min(ih,trunc(ih*min(1,${targetMaxH}/ih)/2)*2)':flags=lanczos,scale=trunc(iw/2)*2:trunc(ih/2)*2[vout]`
    );

    if (remappedChapters.length > 0) {
      metaPath = buildFFMetadataFile(remappedChapters, keptDuration);
    }

    const buildExportArgs = (useVT) => {
      const args = ['-y', '-hide_banner', '-i', inputPath];
      if (metaPath) {
        args.push('-i', metaPath, '-map_metadata', '1');
      }

      args.push('-filter_complex', segFilters.join(';'), '-map', '[vout]');
      if (probe.hasAudio) {
        args.push('-map', '[acat]');
      } else {
        args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-shortest');
      }

      if (preset === 'email') {
        // Target strictly under 10 MB (9.4 MB safety margin for MP4 container + audio)
        const targetBytes = 9.4 * 1024 * 1024;
        const audioBps = 96_000;
        const totalBps = (targetBytes * 8) / Math.max(1, keptDuration);
        const videoBps = Math.floor(totalBps - audioBps);
        if (videoBps < 140_000) {
          warning =
            'This clip is too long to fit cleanly under 10 MB even at minimum 720p bitrate. Consider trimming it shorter; QuickCast used the lowest practical bitrate.';
        }
        const clampedVideoKbps = Math.max(140, Math.min(2500, Math.floor(videoBps / 1000)));
        args.push(
          '-c:v',
          'libx264',
          '-preset',
          'medium',
          '-b:v',
          `${clampedVideoKbps}k`,
          '-maxrate',
          `${Math.round(clampedVideoKbps * 1.25)}k`,
          '-bufsize',
          `${clampedVideoKbps * 2}k`,
          '-pix_fmt',
          'yuv420p',
          '-r',
          '30',
          '-tag:v',
          'avc1',
          '-c:a',
          'aac',
          '-b:a',
          '96k'
        );
      } else {
        args.push(
          ...getStandardH264Args(1080, useVT, fps),
          '-c:a',
          'aac',
          '-b:a',
          '160k'
        );
      }

      args.push('-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-progress', 'pipe:1', outputPath);
      return args;
    };

    const useVT = preset !== 'email' && encoderMode !== 'cpu' ? await canUseVideoToolbox() : false;
    try {
      await runFfmpeg(buildExportArgs(useVT), { durationSec: keptDuration, onProgress, signal });
    } catch (err) {
      if (!useVT || err.cancelled || (signal && signal.aborted)) throw err;
      await runFfmpeg(buildExportArgs(false), { durationSec: keptDuration, onProgress, signal });
    }
    const outStat = fs.statSync(outputPath);
    if (preset === 'email' && outStat.size > 10 * 1024 * 1024) {
      warning = `Exported file is ${(outStat.size / (1024 * 1024)).toFixed(1)} MB, which exceeds 10 MB. Trim the clip shorter to fit under 10 MB.`;
    }

    return {
      outputPath,
      durationSec: keptDuration,
      sizeBytes: outStat.size,
      warning,
      usedStreamCopy: false
    };
  } catch (err) {
    if (outputPath && fs.existsSync(outputPath)) {
      try {
        fs.unlinkSync(outputPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  } finally {
    if (metaPath && fs.existsSync(metaPath)) {
      fs.unlinkSync(metaPath);
    }
  }
}

async function exportGif({ inputPath, outputPath, trimStart = 0, trimEnd, cuts = [], blurs = [], onProgress = null, signal = null }) {
  if (signal && signal.aborted) {
    if (outputPath && fs.existsSync(outputPath)) {
      try { fs.unlinkSync(outputPath); } catch {}
    }
    throw createAbortError('Export cancelled.');
  }
  const probe = await probeMedia(inputPath);
  const effectiveEnd = trimEnd !== undefined && trimEnd !== null ? Math.min(probe.durationSec, trimEnd) : probe.durationSec;
  const kept = computeKeptIntervals(trimStart, effectiveEnd, cuts);
  if (kept.length === 0) {
    throw new Error('No duration selected for GIF export.');
  }
  const keptDuration = kept.reduce((acc, s) => acc + (s.end - s.start), 0);
  if (keptDuration > 15.05) {
    throw new Error(`GIF export supports selections up to 15 seconds (current selection is ${keptDuration.toFixed(1)}s).`);
  }

  const { filters: blurFilters, outputLabel: blurredV } = buildBlurChain(blurs, probe.width, probe.height, '[0:v]');
  const segFilters = [...blurFilters];
  const vCount = kept.length;

  if (vCount === 1) {
    const s = kept[0];
    segFilters.push(`${blurredV}trim=start=${s.start.toFixed(3)}:end=${s.end.toFixed(3)},setpts=PTS-STARTPTS[vcat]`);
  } else {
    const vSplits = kept.map((_, idx) => `[vs_${idx}]`).join('');
    segFilters.push(`${blurredV}split=${vCount}${vSplits}`);
    const vLabels = [];
    kept.forEach((s, idx) => {
      const vl = `[vc_${idx}]`;
      segFilters.push(`[vs_${idx}]trim=start=${s.start.toFixed(3)}:end=${s.end.toFixed(3)},setpts=PTS-STARTPTS${vl}`);
      vLabels.push(vl);
    });
    segFilters.push(`${vLabels.join('')}concat=n=${vCount}:v=1:a=0[vcat]`);
  }

  segFilters.push(
    `[vcat]fps=12,scale='min(800,iw)':-1:flags=lanczos,split[s0][s1]`,
    `[s0]palettegen=max_colors=128:stats_mode=diff[p]`,
    `[s1][p]paletteuse=dither=bayer:bayer_scale=4[gout]`
  );

  try {
    await runFfmpeg(
      ['-y', '-hide_banner', '-i', inputPath, '-filter_complex', segFilters.join(';'), '-map', '[gout]', '-loop', '0', '-progress', 'pipe:1', outputPath],
      { durationSec: keptDuration, onProgress, signal }
    );
  } catch (err) {
    if (outputPath && fs.existsSync(outputPath)) {
      try {
        fs.unlinkSync(outputPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  }

  const st = fs.statSync(outputPath);
  return { outputPath, durationSec: keptDuration, sizeBytes: st.size };
}

module.exports = {
  THUMBNAIL_VF,
  resolveFfmpegPath,
  getStandardH264Args,
  runFfmpeg,
  probeMedia,
  finalizeRecording,
  generateThumbnail,
  getWaveform,
  detectSilences,
  computeKeptIntervals,
  exportEditedVideo,
  exportGif
};
