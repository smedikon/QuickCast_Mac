const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

function resolveHelperPath() {
  if (process.resourcesPath) {
    const prodPath = path.join(process.resourcesPath, 'bin', 'quickcast-mac-helper');
    if (fs.existsSync(prodPath)) {
      return prodPath;
    }
  }
  const archPath = path.resolve(__dirname, '..', '..', 'build', 'bin', process.arch, 'quickcast-mac-helper');
  if (fs.existsSync(archPath)) {
    return archPath;
  }
  return null;
}

function runHelper(args, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const bin = resolveHelperPath();
    if (!bin) {
      return reject(new Error('quickcast-mac-helper binary not found.'));
    }
    execFile(bin, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error(stderr || err.message));
      }
      try {
        resolve(JSON.parse(stdout.trim() || '{}'));
      } catch {
        resolve({ raw: stdout.trim() });
      }
    });
  });
}

async function copyFileToClipboard(filePath) {
  return runHelper(['copy-file', filePath], 5000);
}

async function checkScreenPermissionPreflight() {
  try {
    const res = await runHelper(['check-screen'], 3000);
    return Boolean(res.preflight);
  } catch {
    return null;
  }
}

async function requestScreenPermissionPreflight() {
  try {
    const res = await runHelper(['request-screen'], 3000);
    return Boolean(res.preflight);
  } catch {
    return null;
  }
}

async function getWindowInfo(cgWindowId) {
  try {
    return await runHelper(['window-info', String(cgWindowId)], 2500);
  } catch {
    return { exists: false };
  }
}

function startInputMonitor(onEvent) {
  const bin = resolveHelperPath();
  if (!bin) {
    return {
      axTrusted: false,
      stop: () => {}
    };
  }
  const proc = spawn(bin, ['monitor-input'], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  let buffer = '';
  proc.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      try {
        const parsed = JSON.parse(line);
        onEvent(parsed);
      } catch {
        // ignore malformed line
      }
    }
  });

  proc.on('error', () => {
    // fail softly
  });

  return {
    stop: () => {
      try {
        proc.stdin.end();
      } catch {
        // ignore
      }
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
  };
}

module.exports = {
  resolveHelperPath,
  copyFileToClipboard,
  checkScreenPermissionPreflight,
  requestScreenPermissionPreflight,
  getWindowInfo,
  startInputMonitor
};
