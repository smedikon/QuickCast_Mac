const { execSync } = require('child_process');
const path = require('path');

function findDeveloperIdIdentity() {
  try {
    const out = execSync('security find-identity -v -p codesigning', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const match = out.match(/"(Developer ID Application:[^"]+)"/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

const devId = process.env.CSC_NAME || findDeveloperIdIdentity();
const hasNotaryCreds =
  Boolean(devId) &&
  Boolean(process.env.APPLE_ID) &&
  Boolean(process.env.APPLE_APP_SPECIFIC_PASSWORD) &&
  Boolean(process.env.APPLE_TEAM_ID);

console.log(
  devId
    ? `[electron-builder] Using signing identity: ${devId}`
    : '[electron-builder] No Developer ID certificate found — building ad-hoc signed universal app ("-").'
);

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'com.quickcast.mac',
  productName: 'QuickCast',
  copyright: 'Copyright © 2026 QuickCast Contributors',
  directories: {
    output: 'dist',
    buildResources: 'build'
  },
  files: [
    'package.json',
    'src/**/*',
    'build/trayTemplate*.png',
    'build/trayRec*.png',
    '!node_modules/**',
    '!test/**',
    '!build/bin/**',
    '!build/icon.iconset/**',
    '!scripts/**'
  ],
  asar: true,
  compression: 'maximum',
  electronLanguages: ['en', 'en-US'],
  extraResources: [
    {
      from: 'build/bin/${arch}/ffmpeg',
      to: 'bin/ffmpeg'
    },
    {
      from: 'build/bin/${arch}/quickcast-mac-helper',
      to: 'bin/quickcast-mac-helper'
    }
  ],
  mac: {
    category: 'public.app-category.productivity',
    artifactName: '${productName}-${version}-${arch}.${ext}',
    icon: 'build/icon.icns',
    minimumSystemVersion: '13.0',
    target: [
      {
        target: 'dmg',
        arch: ['universal']
      },
      {
        target: 'zip',
        arch: ['universal']
      }
    ],
    identity: devId || '-',
    hardenedRuntime: Boolean(devId),
    gatekeeperAssess: false,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    notarize: hasNotaryCreds,
    extendInfo: {
      LSMinimumSystemVersion: '13.0',
      NSCameraUsageDescription:
        'QuickCast uses your camera to show the optional webcam bubble in your screen recordings.',
      NSMicrophoneUsageDescription:
        'QuickCast uses your microphone to record your voice narration.',
      NSAudioCaptureUsageDescription:
        'QuickCast can capture computer system audio during screen recordings when enabled.',
      NSScreenCaptureUsageDescription:
        'QuickCast captures your screen or selected application window to create MP4 recordings.'
    }
  },
  dmg: {
    format: 'ULFO',
    title: 'QuickCast',
    icon: 'build/icon.icns',
    iconSize: 96,
    contents: [
      { x: 150, y: 185 },
      { x: 410, y: 185, type: 'link', path: '/Applications' }
    ],
    window: {
      width: 560,
      height: 370
    }
  },
  afterPack: async (context) => {
    const fs = require('fs');
    const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
    const binDir = path.join(appPath, 'Contents', 'Resources', 'bin');
    for (const name of ['ffmpeg', 'quickcast-mac-helper']) {
      const p = path.join(binDir, name);
      if (fs.existsSync(p)) {
        fs.chmodSync(p, 0o755);
      }
    }

    // Strip unused Electron .lproj locales, keeping English only.
    const keepLocales = new Set(['en.lproj', 'en_US.lproj', 'en-US.lproj', 'Base.lproj']);
    const pruneLprojIn = (dir) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name.endsWith('.lproj') && !keepLocales.has(entry.name)) {
          fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
        }
      }
    };
    pruneLprojIn(path.join(appPath, 'Contents', 'Resources'));
    const frameworksDir = path.join(appPath, 'Contents', 'Frameworks');
    if (fs.existsSync(frameworksDir)) {
      for (const fw of fs.readdirSync(frameworksDir, { withFileTypes: true })) {
        if (fw.isDirectory() && fw.name.endsWith('.framework')) {
          pruneLprojIn(path.join(frameworksDir, fw.name, 'Resources'));
          pruneLprojIn(path.join(frameworksDir, fw.name, 'Versions', 'A', 'Resources'));
        }
      }
    }
  }
};
