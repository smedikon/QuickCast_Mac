# QuickCast for macOS — Free, Local Screen & Camera Recorder

**QuickCast** is a free, open-source, 100% local desktop screen & camera recorder for **macOS 13 Ventura and later** (Universal binary for both **Apple silicon** and **Intel** Macs). Record bug reproductions, demos, and walkthroughs with a webcam bubble, live microphone/system audio, chapter markers, and a built-in non-destructive MP4/GIF editor.

No accounts, no cloud uploads, no telemetry, and zero network calls — everything stays on your Mac.

---

## Documentation & Live Site

- **[Live Website & Interactive Docs (`smedikon.github.io/QuickCast_Mac`)](https://smedikon.github.io/QuickCast_Mac/)** — download QuickCast, copy install commands, try the live screen preview & export size calculator, and browse architecture & workflow artifacts.
- **[Full Visual Documentation (`docs/DOCUMENTATION.md`)](docs/DOCUMENTATION.md)** — rendered directly on GitHub with screenshots of every view, architecture & workflow diagrams, macOS permissions walkthrough, feature reference, FAQ, and 5 engineering playbooks.
- **[Design System (`DESIGN.md`)](DESIGN.md)** — Hallmark **Console** (`console: graphite`) tokens, self-hosted **Host Grotesk** + **Atkinson Hyperlegible Mono** (`tabular-nums`) type scale, `4px` spacing rhythm, and WCAG AA contrast matrix.
- **[Contributing Guide (`CONTRIBUTING.md`)](CONTRIBUTING.md)** & **[MIT License](LICENSE)**
- **[Latest Installer Release (`v1.0.0`)](../../releases)** — download **`QuickCast-1.0.0-universal.dmg`** directly from GitHub Releases.

---

## ASSUMPTIONS

1. **Electron & macOS Target**: Built on Electron 35 (`macOS 13.0` minimum deployment target) packaged as a universal (`x86_64` + `arm64`) `.dmg` using `electron-builder` and `@electron/universal`.
2. **Bundled Native Helpers**: In addition to bundling `ffmpeg` (`ffmpeg-static` release `b6.1.1` for both `x64` and `arm64`), QuickCast includes a compiled universal Swift helper (`quickcast-mac-helper`) inside `QuickCast.app/Contents/Resources/bin/` for copying `.mp4` files directly to the macOS clipboard (`NSPasteboard`), querying window bounds (`CGWindowListCopyWindowInfo`), checking Screen Recording preflight (`CGPreflightScreenCaptureAccess`), and optionally listening for mouse clicks and shortcut keystrokes during Tutorial recordings.
3. **Code Signing**: When built on a machine without an Apple Developer ID Application certificate, the build produces an **ad-hoc signed** (`identity: "-"`) universal `.dmg` with macOS camera/microphone entitlements. When a `Developer ID Application` certificate is present (and optional `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` environment variables are set), `electron-builder` automatically signs with Hardened Runtime and notarizes.
4. **Computer Audio Capture**: Uses Chromium/Electron's native macOS loopback audio (`MacLoopbackAudioForScreenShare`, supported on macOS 14.2+ Sonoma and later). When native loopback is unavailable on an older macOS version or hardware configuration, QuickCast automatically checks for the free **BlackHole** virtual audio driver; if neither is available, it explains the limitation clearly and continues recording with microphone audio without failing.
5. **Editor Defaults**: Auto-trim silence detection uses `-35 dB` noise floor and a default `1.5 s` minimum pause threshold (user-adjustable). The **For email** preset targets under `9.4 MB` at 720p so the final MP4 container fits under `10 MB`, warning if a long clip cannot fit. Animated GIF export supports selections up to `15 seconds` at `12 fps` (max 800 px wide).
6. **Hotkeys & Keystroke Privacy**: Global shortcuts are fixed at `⌘⇧R` (Start/Stop), `⌘⇧P` (Pause/Resume), and `⌘⇧M` (Chapter Marker). Keystroke overlay captures modified shortcuts (`⌘S`, `⇧⌘P`, `⌃C`, `⏎`, `⎋`, etc.) rather than logging plain prose typing.

---

## Visual Overview

| Main Capture Workbench (Idle) | Live Recording State |
| :---: | :---: |
| ![QuickCast Main Window](docs/screenshots/main-window-idle.png) | ![QuickCast Recording State](docs/screenshots/main-window-recording.png) |

| Non-Destructive Editor (Trim, Cuts & Timed Blur) | Floating Control Bar |
| :---: | :---: |
| ![QuickCast Editor View](docs/screenshots/editor-view.png) | ![QuickCast Floating Control Bar](docs/screenshots/floating-controlbar.png) |

### Local Architecture

![QuickCast Local Architecture Diagram](docs/diagrams/architecture.svg)

---

## Design System (`Console` — see `DESIGN.md`)

QuickCast uses the **Hallmark `Console` (`console: graphite`)** design system defined in [DESIGN.md](DESIGN.md) and [src/renderer/tokens.css](src/renderer/tokens.css):

- **Stepped Graphite Surfaces**: `--color-paper` (`#0F1115`), `--color-paper-2` (`#16191F`), and recessed `--color-paper-3` (`#090B0E`) separated by `1px` hairline seams (`#2B303B`)
- **Operator & Instrument Signals**: Warm Amber (`#E5AF36`) for primary operator actions, Cool Blue (`#76B2F5`) for active hardware/preset configuration, and Vermilion (`#F26457` / `#B42519`) exclusively for live recording status and **Stop**
- **Typography**: Self-hosted **Host Grotesk** for headings, labels, and controls; self-hosted **Atkinson Hyperlegible Mono** (`tabular-nums`) for timecodes, durations, sizes, and paths

---

## Installation

### Option 1: Homebrew (Recommended)

Installs `QuickCast.app` into `/Applications`, clears Gatekeeper quarantine automatically, and supports `brew upgrade`:

```bash
brew tap smedikon/tap
brew trust smedikon/tap
brew install --cask smedikon/tap/quickcast
```

### Option 2: One-Line Terminal Installer

Downloads the latest universal release `.dmg`, verifies its SHA-256 checksum, installs into `/Applications`, and launches QuickCast:

```bash
curl -fsSL https://raw.githubusercontent.com/smedikon/QuickCast_Mac/main/install.sh | bash
```

### Option 3: Manual `.dmg` Download

1. Download **`QuickCast-1.0.0-universal.dmg`** from [GitHub Releases](../../releases) (or `dist/` after building).
2. Double-click **`QuickCast-1.0.0-universal.dmg`** to mount it and drag **QuickCast** into **Applications**.
3. Eject the QuickCast disk image.

#### First-Open Steps for Manual `.dmg` Downloads

- **If built with a Developer ID certificate and notarized**: Double-click **QuickCast** in `/Applications` normally.
- **If using the ad-hoc signed community release**: macOS Gatekeeper will warn the first time you open it:
  1. Open **Finder → Applications**.
  2. **Right-click** (or **Control-click**) **QuickCast.app** and choose **Open** from the shortcut menu.
  3. Click **Open** in the confirmation dialog. *(If macOS Sequoia/Sonoma still blocks it, go to **System Settings → Privacy & Security**, scroll down to Security, click **Open Anyway**, and authenticate.)*
  4. After this one-time step, QuickCast opens normally with a regular double-click. *(Using Option 1 Homebrew or Option 2 `install.sh` handles this automatically.)*

---

## macOS Permissions Walkthrough

On first launch, QuickCast opens the **macOS Permissions Check** panel automatically (and you can reopen it anytime from **Permissions** in the header or **Settings**):

![QuickCast Permissions Panel](docs/screenshots/permissions-modal.png)

1. **Screen Recording** — `System Settings → Privacy & Security → Screen Recording`  
   Toggle **QuickCast** **ON**. macOS typically requires quitting and reopening an app after enabling Screen Recording; QuickCast detects this state and displays a **Relaunch QuickCast** button for you.
2. **Camera** — `System Settings → Privacy & Security → Camera`  
   Click **Request** (or **Open Settings**). Used only for the optional circular webcam bubble. If denied, screen-only recording continues to work.
3. **Microphone** — `System Settings → Privacy & Security → Microphone`  
   Click **Request** (or **Open Settings**). Used for voice narration and the 3-second **Test my setup** check. If denied, silent screen recording still works.

---

## One-Page Usage Guide

**Presets**  
Pick a workflow in one click right on the home screen: **Bug report** (single application window, 1080p, computer audio on where available, camera off), **Tutorial / how-to** (full screen, circular camera bubble on, mouse click-highlight ring on, 3-second countdown on), or **Quick share** (720p compact file, camera off). Tweak any toggles—quality, bubble size (`S`/`M`/`L`), mirror, countdown, click ring, or keystroke overlay—and click **Save current as preset** to reuse your own setup. Use **Test my setup** at the top at any time for a quick 3-second mic and camera playback check.

**Case Naming**  
Before recording (or afterward in the Library/Editor), enter a ticket or project identifier in **Case or project ID** (for example `CASE-104892`). QuickCast automatically names the file `<ID> - QuickCast YYYY-MM-DD HHmm.mp4` (or `QuickCast YYYY-MM-DD HHmm.mp4` when blank) and writes a matching `.txt` sidecar file next to it containing the case ID, timestamp, duration, captured app/window title, resolution, and chapter markers—ready to attach straight to a support ticket.

**Editor**  
When you press **Stop** (or click any clip in **Recent recordings**), the lightweight non-destructive Editor opens without altering your original file. Drag the amber trim handles (or enter exact start/end seconds) to trim the beginning and end, enter a range and click **Cut selection** to remove middle pauses or mistakes (with **Undo last cut** and **Reset all edits**), and manage chapter markers added during recording (`⌘⇧M`) or at the current playhead.

**Silence-Trim**  
In the Editor's **Cuts & auto-trim pauses** panel, set your minimum pause length (default `1.5` seconds) and click **Auto-trim pauses**. QuickCast scans the audio track with bundled `ffmpeg`, reports how many silent stretches were found and their total time, and lets you **Apply pauses as cuts** or **Discard** them before exporting.

**Blur**  
To redact sensitive information such as customer names, license keys, hostnames, or file paths, click **Draw blur region** and drag a rectangle directly over the video preview. Adjust the **From** and **To** timestamps for each blur box (multiple blur regions are supported), preview the masked area while scrubbing, and export—QuickCast applies an FFmpeg blur filter only inside that rectangle during that exact time window.

**Sharing**  
Right after stopping a recording, from any card in **Recent recordings**, or after exporting in the Editor, click **Copy video file** to place the actual `.mp4` onto the macOS clipboard so you can paste (`⌘V`) directly into Slack, Microsoft Teams, Mail, or Finder. You can also click **Copy file path**, **Reveal in Finder**, export **Standard HD MP4 (1080p)** or **Email MP4 (720p, under 10 MB)** (`- edited.mp4`), or export any selection of 15 seconds or less as an **Animated GIF** for issue trackers and docs.

### Quick Hotkey Reference

| Shortcut | Action | Scope |
| :--- | :--- | :--- |
| `⌘ + ⇧ + R` | Start or Stop recording | Global (works in any app) |
| `⌘ + ⇧ + P` | Pause or Resume (single continuous MP4) | Global (works in any app) |
| `⌘ + ⇧ + M` | Drop a Chapter Marker | Global (works in any app) |
| `⌘ + ,` | Open Settings | In QuickCast |
| `⌘ + Q` | Quit QuickCast | In QuickCast |

---

## Performance & Privacy Architecture

- **Hardware-Accelerated Encoding**: Standard `1080p` / `720p` MP4 finalization and export automatically use Apple **VideoToolbox** (`h264_videotoolbox`) with seamless fallback to `libx264` when needed.
- **Non-Blocking Crash Recovery**: Live 1-second `.webm` chunks flush through an async serialized `FileHandle.datasync()` queue so disk safety never stalls the Electron main thread or hotkeys.
- **Zero-Bloat Universal Bundle**: Production `dependencies` are empty (`ffmpeg` and stripped universal Swift helpers sit in `Contents/Resources/bin/`), packed into an `ULFO` (LZFSE) compressed `.dmg`, with `connect-src 'none'` CSP across every window.

## Team & Issue-Tracker Sharing

- **Single file to share with anyone**: Send **`QuickCast-1.0.0-universal.dmg`** from [GitHub Releases](../../releases) (one universal installer for both Apple silicon and Intel Macs).
- **Universal MP4 + `.txt` sidecars**: Standard **MP4 (H.264 + AAC, `+faststart`)** clips play everywhere (QuickTime, Safari, Chrome, Slack, Teams, Mail, GitHub, Jira, Linear) alongside optional `.txt` case metadata.

---

## Rebuilding from Source

Requirements: macOS with Xcode Command Line Tools (`swiftc`, `iconutil`), Node.js 20+, and `npm`.

```bash
npm install
npm run dist
```

- `npm install` runs `scripts/prepare-binaries.js` (`postinstall`), which generates `build/icon.icns` and menu bar icons, compiles `quickcast-mac-helper` for both `x86_64` and `arm64`, and caches universal `ffmpeg` binaries (`x64` and `arm64`) under `build/bin/`.
- `npm run dist` builds the universal macOS `.dmg` installer under `dist/`.
- `npm run test:acceptance` runs automated verification across MP4 finalization, case sidecar creation, trim/cut duration math, silence detection & removal, corner blur verification, `<10 MB` email preset, animated GIF export, crash recovery, and design-token/CSP checks.
