const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const https = require('https');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const buildDir = path.join(rootDir, 'build');
const binDir = path.join(buildDir, 'bin');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    const request = (targetUrl, redirects = 0) => {
      if (redirects > 8) {
        return reject(new Error(`Too many redirects for ${url}`));
      }
      https
        .get(
          targetUrl,
          {
            headers: {
              'User-Agent': 'QuickCast-Builder/1.0'
            }
          },
          (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
              res.resume();
              return request(res.headers.location, redirects + 1);
            }
            if (res.statusCode !== 200) {
              res.resume();
              return reject(new Error(`HTTP ${res.statusCode} downloading ${targetUrl}`));
            }
            const out = fs.createWriteStream(destPath);
            res.pipe(out);
            out.on('finish', () => out.close(resolve));
            out.on('error', reject);
          }
        )
        .on('error', reject);
    };
    request(url);
  });
}

async function gunzipFile(gzPath, destPath) {
  await new Promise((resolve, reject) => {
    const inp = fs.createReadStream(gzPath);
    const out = fs.createWriteStream(destPath);
    const gunzip = zlib.createGunzip();
    inp.pipe(gunzip).pipe(out);
    out.on('finish', () => {
      fs.chmodSync(destPath, 0o755);
      resolve();
    });
    inp.on('error', reject);
    gunzip.on('error', reject);
    out.on('error', reject);
  });
}

function generateIcons() {
  ensureDir(buildDir);
  const icnsPath = path.join(buildDir, 'icon.icns');
  const iconsetDir = path.join(buildDir, 'icon.iconset');
  console.log('[prepare:mac] Generating QuickCast app icon & tray icons...');
  execFileSync('/usr/bin/swift', [path.join(__dirname, 'generate-icons.swift'), buildDir], {
    stdio: 'inherit'
  });
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconsetDir, '-o', icnsPath], {
    stdio: 'inherit'
  });
  console.log(`[prepare:mac] Created ${icnsPath}`);
}

function compileNativeHelper() {
  const helperSrc = path.join(__dirname, 'quickcast-mac-helper.swift');
  const targets = [
    { arch: 'x64', triple: 'x86_64-apple-macosx13.0' },
    { arch: 'arm64', triple: 'arm64-apple-macosx13.0' }
  ];

  for (const { arch, triple } of targets) {
    const outDir = path.join(binDir, arch);
    ensureDir(outDir);
    const outFile = path.join(outDir, 'quickcast-mac-helper');
    console.log(`[prepare:mac] Compiling quickcast-mac-helper (${triple})...`);
    execFileSync('/usr/bin/swiftc', ['-O', '-target', triple, helperSrc, '-o', outFile], {
      stdio: 'inherit'
    });
    try {
      execFileSync('/usr/bin/strip', ['-x', outFile], { stdio: 'ignore' });
    } catch {
      // strip is best-effort
    }
    fs.chmodSync(outFile, 0o755);
  }
}

async function prepareFFmpegBinaries() {
  let releaseTag = 'b6.1.1';
  try {
    const ffPkg = require(path.join(rootDir, 'node_modules', 'ffmpeg-static', 'package.json'));
    if (ffPkg['ffmpeg-static'] && ffPkg['ffmpeg-static']['binary-release-tag']) {
      releaseTag = ffPkg['ffmpeg-static']['binary-release-tag'];
    }
  } catch {
    // Use default b6.1.1 if ffmpeg-static isn't installed yet
  }

  const archList = ['x64', 'arm64'];
  for (const arch of archList) {
    const outDir = path.join(binDir, arch);
    ensureDir(outDir);
    const destBin = path.join(outDir, 'ffmpeg');
    if (fs.existsSync(destBin) && fs.statSync(destBin).size > 10_000_000) {
      fs.chmodSync(destBin, 0o755);
      console.log(`[prepare:mac] ffmpeg (${arch}) already cached.`);
      continue;
    }

    // If host arch matches installed ffmpeg-static binary, copy it directly
    const hostStaticBin = path.join(rootDir, 'node_modules', 'ffmpeg-static', 'ffmpeg');
    if (arch === process.arch && fs.existsSync(hostStaticBin) && fs.statSync(hostStaticBin).size > 10_000_000) {
      fs.copyFileSync(hostStaticBin, destBin);
      fs.chmodSync(destBin, 0o755);
      console.log(`[prepare:mac] Copied host ffmpeg (${arch}) from ffmpeg-static.`);
      continue;
    }

    const gzName = `ffmpeg-darwin-${arch}.gz`;
    const url = `https://github.com/eugeneware/ffmpeg-static/releases/download/${releaseTag}/${gzName}`;
    const tmpGz = path.join(outDir, gzName);
    console.log(`[prepare:mac] Downloading ${url}...`);
    await downloadFile(url, tmpGz);
    await gunzipFile(tmpGz, destBin);
    fs.unlinkSync(tmpGz);
    console.log(`[prepare:mac] Prepared ffmpeg (${arch}) at ${destBin}`);
  }
}

async function main() {
  if (process.platform !== 'darwin') {
    console.log('[prepare:mac] Skipping macOS binary preparation on non-darwin host.');
    return;
  }
  generateIcons();
  compileNativeHelper();
  await prepareFFmpegBinaries();
}

main().catch((err) => {
  console.error('[prepare:mac] Failed:', err);
  process.exit(1);
});
