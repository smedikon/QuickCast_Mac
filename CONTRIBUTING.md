# Contributing to QuickCast for macOS

Thanks for helping improve **QuickCast**! Everything in QuickCast runs 100% locally with zero telemetry or external network calls.

## Prerequisites

- **macOS 13 Ventura or later** (Apple silicon or Intel)
- **Xcode Command Line Tools** (`swift`, `swiftc`, `iconutil`): `xcode-select --install`
- **Node.js 20+** and `npm`

## Local Development Setup

```bash
git clone https://github.com/smedikon/QuickCast_Mac.git
cd QuickCast_Mac
npm install
npm start
```

`npm install` triggers `scripts/prepare-binaries.js`, which:
1. Generates `build/icon.icns` and menu-bar tray icons via `scripts/generate-icons.swift`.
2. Compiles `scripts/quickcast-mac-helper.swift` for both `x86_64` and `arm64` and strips symbol tables.
3. Caches universal `ffmpeg` binaries (`x64` and `arm64`) in `build/bin/`.

## Verification & Testing

Run the automated test suite and Electron smoke check before opening a pull request:

```bash
npm run test:acceptance
ELECTRON_SMOKE_TEST=1 npx electron .
```

To build a universal macOS `.dmg` locally:

```bash
npm run dist
```

## Cutting a New Release

1. Update the version and create a git tag:
   ```bash
   npm version patch
   git push --follow-tags
   ```
2. `.github/workflows/release.yml` automatically runs `npm run test:acceptance`, builds `QuickCast-<version>-universal.dmg`, generates `SHA256SUMS.txt`, and publishes both assets to the GitHub Release.
3. Adding an optional `HOMEBREW_TAP_TOKEN` repository secret (with repo write access to `smedikon/homebrew-tap`) lets the workflow auto-update `Casks/quickcast.rb` as well.

## UI & Design System Rules

- All styles consume tokens from `src/renderer/tokens.css` as documented in `DESIGN.md`.
- Keep literal hex colors out of `src/renderer/styles.css`.
- Keep `connect-src 'none'` intact across all HTML views in `src/renderer/`.
