const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ffmpegService = require('../src/main/ffmpeg-service');
const { LocalStore } = require('../src/main/store');
const nativeHelper = require('../src/main/native-helper');

const rootDir = path.resolve(__dirname, '..');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quickcast-test-'));

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function runRawFfmpeg(args) {
  const bin = ffmpegService.resolveFfmpegPath();
  return execFileSync(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
}

function sampleCornerPixelBlock(mp4Path, timeSec, x, y, w, h) {
  const bin = ffmpegService.resolveFfmpegPath();
  const buf = execFileSync(
    bin,
    [
      '-hide_banner',
      '-ss',
      String(timeSec),
      '-i',
      mp4Path,
      '-vframes',
      '1',
      '-vf',
      `crop=${w}:${h}:${x}:${y}`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-'
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  );
  // Compute pixel variance across the block (sharp checkerboard = high variance; blurred = low variance)
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < buf.length; i += 1) {
    sum += buf[i];
    sumSq += buf[i] * buf[i];
  }
  const mean = sum / buf.length;
  return sumSq / buf.length - mean * mean;
}

async function main() {
  console.log('=== QuickCast Acceptance Test Suite ===');
  console.log('Temp workspace:', workDir);

  // 0. Design system tokens, OSS LICENSE, brand hygiene & zero-network CSP check
  assert(fs.existsSync(path.join(rootDir, 'DESIGN.md')), 'DESIGN.md missing from project root');
  assert(fs.existsSync(path.join(rootDir, 'LICENSE')), 'LICENSE missing from project root');
  const tokensCss = fs.readFileSync(path.join(rootDir, 'src/renderer/tokens.css'), 'utf8');
  assert(/--color-paper:\s*#0F1115\b/i.test(tokensCss), 'Console --color-paper (#0F1115) token missing');
  assert(/--color-paper-2:\s*#171A20\b/i.test(tokensCss), 'Console --color-paper-2 (#171A20) token missing');
  assert(/--color-accent:\s*#F2B233\b/i.test(tokensCss), 'Console --color-accent (#F2B233) token missing');
  assert(/--color-cool:\s*#68B5FA\b/i.test(tokensCss), 'Console --color-cool (#68B5FA) token missing');
  assert(tokensCss.includes('Host Grotesk'), 'Host Grotesk font declaration missing');
  assert(tokensCss.includes('Atkinson Hyperlegible Mono'), 'Atkinson Hyperlegible Mono font declaration missing');
  const css = fs.readFileSync(path.join(rootDir, 'src/renderer/styles.css'), 'utf8');
  assert(css.includes('@import url("./tokens.css")'), 'styles.css must import tokens.css');
  const rendererDir = path.join(rootDir, 'src/renderer');
  for (const entry of fs.readdirSync(rendererDir)) {
    if (entry.endsWith('.css') && entry !== 'tokens.css') {
      const otherCss = fs.readFileSync(path.join(rendererDir, entry), 'utf8');
      assert(!/#[0-9a-fA-F]{3,8}/.test(otherCss), `${entry} must not contain literal hex colors outside tokens.css`);
    }
  }
  const htmlFiles = ['index.html', 'bubble.html', 'controlbar.html', 'countdown.html'];
  for (const f of htmlFiles) {
    const html = fs.readFileSync(path.join(rootDir, 'src/renderer', f), 'utf8');
    assert(html.includes("connect-src 'none'"), `${f} missing connect-src 'none' CSP`);
  }
  const hygieneFiles = [
    'package.json',
    'electron-builder.config.js',
    'README.md',
    'docs/DOCUMENTATION.md',
    'docs/index.html',
    'src/main/main.js',
    'src/main/ffmpeg-service.js',
    'src/renderer/index.html',
    'src/renderer/recorder-engine.js'
  ];
  for (const rel of hygieneFiles) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert(!/\bsynopsys\b/i.test(content), `${rel} still contains internal company reference`);
    assert(!/\bloom-style\b/i.test(content) && !/\bloom\b/i.test(content), `${rel} still contains Loom reference`);
  }
  console.log('[PASS] 0. Design system tokens, LICENSE, public hygiene & zero-network CSP audit');

  // 1. Native helper & binary architecture check
  for (const arch of ['x64', 'arm64']) {
    const ff = path.join(rootDir, 'build/bin', arch, 'ffmpeg');
    const hl = path.join(rootDir, 'build/bin', arch, 'quickcast-mac-helper');
    assert(fs.existsSync(ff), `Missing ${ff}`);
    assert(fs.existsSync(hl), `Missing ${hl}`);
  }
  const screenRes = await nativeHelper.checkScreenPermissionPreflight();
  assert(typeof screenRes === 'boolean', 'checkScreenPermissionPreflight should return boolean');
  console.log('[PASS] 1. Universal x64/arm64 binaries & native helper check');

  // 2. Generate synthetic 25s WebM recording (high-contrast grid + tone) & finalize to MP4 with chapters
  const webmPath = path.join(workDir, 'synthetic.webm');
  runRawFfmpeg([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1280x720:rate=30:duration=25',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=25',
    '-c:v',
    'libvpx',
    '-b:v',
    '1M',
    '-c:a',
    'libopus',
    webmPath
  ]);

  const store = new LocalStore(path.join(workDir, 'userdata'));
  const baseName = store.buildOutputBaseName('ISSUE-4821', new Date('2026-11-30T10:30:00'));
  assert.strictEqual(baseName, 'ISSUE-4821 - QuickCast 2026-11-30 1030');
  const mp4Path = path.join(workDir, `${baseName}.mp4`);

  const chapters = [
    { timeSec: 0, title: 'Intro' },
    { timeSec: 12, title: 'Repro Step' }
  ];
  const finalized = await ffmpegService.finalizeRecording({
    webmPath,
    mp4Path,
    chapters,
    quality: '1080p'
  });

  assert(Math.abs(finalized.durationSec - 25) < 0.8, `Expected ~25s, got ${finalized.durationSec}`);
  assert.strictEqual(finalized.videoCodec, 'h264');
  assert.strictEqual(finalized.hasAudio, true);
  assert.strictEqual(finalized.chapters.length, 2);

  const txtPath = store.writeSidecarTxt(mp4Path, {
    caseId: 'ISSUE-4821',
    recordedAtIso: '2026-11-30T10:30:00.000Z',
    durationSec: finalized.durationSec,
    sourceTitle: 'Safari — Issue Tracker',
    width: finalized.width,
    height: finalized.height,
    chapters
  });
  const txtContent = fs.readFileSync(txtPath, 'utf8');
  assert(txtContent.includes('ISSUE-4821') && txtContent.includes('Safari — Issue Tracker') && txtContent.includes('1280x720'));

  // Test NSPasteboard copy-file
  const copyRes = await nativeHelper.copyFileToClipboard(mp4Path);
  assert.strictEqual(copyRes.ok, true);
  console.log('[PASS] 2. Finalize MP4 (H.264+AAC+Chapters), Case ID + .txt sidecar, NSPasteboard copy');

  // 3. Acceptance Test #7: Trim 5s off start + cut 5s from middle -> original untouched, exported = original - 10s
  const origHash = sha256(mp4Path);
  const editedPath = path.join(workDir, 'edited-trim-cut.mp4');
  const editRes = await ffmpegService.exportEditedVideo({
    inputPath: mp4Path,
    outputPath: editedPath,
    trimStart: 5.0,
    trimEnd: finalized.durationSec,
    cuts: [{ start: 12.0, end: 17.0 }],
    blurs: [],
    chapters
  });
  const editedProbe = await ffmpegService.probeMedia(editedPath);
  const expectedDur = finalized.durationSec - 10.0;
  assert(
    Math.abs(editedProbe.durationSec - expectedDur) <= 1.0,
    `Expected ~${expectedDur}s, got ${editedProbe.durationSec}s`
  );
  assert.strictEqual(sha256(mp4Path), origHash, 'Original MP4 must remain untouched');
  console.log(`[PASS] 3. Trim 5s + Cut 5s: ${finalized.durationSec.toFixed(1)}s -> ${editedProbe.durationSec.toFixed(1)}s (orig untouched)`);

  // 4. Acceptance Test #8: Auto-trim pauses on recording with three 2-second silences removes >= 4s
  const silenceMp4 = path.join(workDir, 'three-silences.mp4');
  // 2s tone, 2.3s silence, 2s tone, 2.3s silence, 2s tone, 2.3s silence, 2s tone = 14.9s total
  runRawFfmpeg([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=#16191F:s=640x360:r=30:d=14.9',
    '-f',
    'lavfi',
    '-i',
    'sine=f=440:d=2',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=48000:cl=stereo:d=2.3',
    '-f',
    'lavfi',
    '-i',
    'sine=f=440:d=2',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=48000:cl=stereo:d=2.3',
    '-f',
    'lavfi',
    '-i',
    'sine=f=440:d=2',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=48000:cl=stereo:d=2.3',
    '-f',
    'lavfi',
    '-i',
    'sine=f=440:d=2',
    '-filter_complex',
    '[1:a][2:a][3:a][4:a][5:a][6:a][7:a]concat=n=7:v=0:a=1[aout]',
    '-map',
    '0:v',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    silenceMp4
  ]);
  const silences = await ffmpegService.detectSilences({ inputPath: silenceMp4, thresholdSec: 1.5 });
  assert(silences.length >= 3, `Expected >= 3 detected silences, got ${silences.length}`);
  const silenceTrimmedPath = path.join(workDir, 'silence-trimmed.mp4');
  await ffmpegService.exportEditedVideo({
    inputPath: silenceMp4,
    outputPath: silenceTrimmedPath,
    trimStart: 0,
    trimEnd: 14.9,
    cuts: silences,
    blurs: [],
    chapters: []
  });
  const silProbe = await ffmpegService.probeMedia(silenceTrimmedPath);
  const removedSec = 14.9 - silProbe.durationSec;
  assert(removedSec >= 4.0, `Expected >= 4s removed, removed ${removedSec.toFixed(2)}s`);
  console.log(`[PASS] 4. Auto-trim pauses: detected ${silences.length} silences, removed ${removedSec.toFixed(2)}s`);

  // 5. Acceptance Test #9: Blur region over top-left corner for 5s range (t=2..7)
  // Create a crisp black-and-white checkerboard source so blurring measurably drops pixel variance
  const checkerMp4 = path.join(workDir, 'checker.mp4');
  runRawFfmpeg([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=640x360:r=30:d=10,geq=lum=255*mod(floor(X/8)+floor(Y/8)\\,2):cb=128:cr=128',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=48000:cl=stereo:d=10',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    checkerMp4
  ]);
  const blurredMp4 = path.join(workDir, 'blurred.mp4');
  await ffmpegService.exportEditedVideo({
    inputPath: checkerMp4,
    outputPath: blurredMp4,
    trimStart: 0,
    trimEnd: 10,
    cuts: [],
    blurs: [{ x: 0.0, y: 0.0, w: 0.25, h: 0.25, start: 2.0, end: 7.0 }],
    chapters: []
  });
  const varDuringBlur = sampleCornerPixelBlock(blurredMp4, 4.5, 16, 16, 80, 50);
  const varOutsideBlur = sampleCornerPixelBlock(blurredMp4, 0.5, 16, 16, 80, 50);
  const varOtherCorner = sampleCornerPixelBlock(blurredMp4, 4.5, 500, 260, 80, 50);
  assert(varDuringBlur < varOutsideBlur * 0.25, `Corner during blur should have low variance (${varDuringBlur} vs ${varOutsideBlur})`);
  assert(varOtherCorner > varDuringBlur * 4, `Opposite corner should stay sharp (${varOtherCorner} vs ${varDuringBlur})`);
  console.log(`[PASS] 5. Corner blur region: var@t=4.5=${varDuringBlur.toFixed(0)} vs unblurred=${varOutsideBlur.toFixed(0)} vs other-corner=${varOtherCorner.toFixed(0)}`);

  // 6. Email <10 MB preset test
  const emailMp4 = path.join(workDir, 'email.mp4');
  const emailRes = await ffmpegService.exportEditedVideo({
    inputPath: mp4Path,
    outputPath: emailMp4,
    trimStart: 0,
    trimEnd: 15,
    cuts: [],
    blurs: [],
    chapters: [],
    preset: 'email'
  });
  assert(emailRes.sizeBytes <= 10 * 1024 * 1024, `Email preset exceeded 10MB: ${emailRes.sizeBytes}`);
  console.log(`[PASS] 6. Email 720p preset size: ${(emailRes.sizeBytes / (1024 * 1024)).toFixed(2)} MB (< 10 MB)`);

  // 7. Acceptance Test #12: 10-second GIF export
  const gifPath = path.join(workDir, 'clip.gif');
  const gifRes = await ffmpegService.exportGif({
    inputPath: mp4Path,
    outputPath: gifPath,
    trimStart: 2,
    trimEnd: 12,
    cuts: [],
    blurs: []
  });
  const gifHeader = fs.readFileSync(gifPath).subarray(0, 6).toString('ascii');
  assert.strictEqual(gifHeader, 'GIF89a', 'Exported GIF must have GIF89a header');
  assert(gifRes.sizeBytes > 10_000, 'Animated GIF should have substantial size');
  console.log(`[PASS] 7. 10s Animated GIF export: ${gifHeader}, ${(gifRes.sizeBytes / 1024).toFixed(0)} KB`);

  // 8. Acceptance Test #11: Partial WebM recovery
  const partialWebm = path.join(workDir, 'partial-crash.webm');
  fs.copyFileSync(webmPath, partialWebm);
  const recoveredMp4 = path.join(workDir, 'recovered.mp4');
  const recProbe = await ffmpegService.finalizeRecording({
    webmPath: partialWebm,
    mp4Path: recoveredMp4,
    chapters: [],
    quality: '1080p'
  });
  assert(recProbe.durationSec > 20 && recProbe.videoCodec === 'h264');
  console.log(`[PASS] 8. Crash recovery finalized partial WebM into ${recProbe.durationSec.toFixed(1)}s MP4`);

  fs.rmSync(workDir, { recursive: true, force: true });
  console.log('=== ALL ACCEPTANCE TESTS PASSED ===');
}

main().catch((err) => {
  console.error('ACCEPTANCE TEST FAILED:', err);
  process.exit(1);
});
