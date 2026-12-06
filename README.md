# QuickCast for macOS — Free, Local Screen & Camera Recorder

**QuickCast** (`v1.1.0`) is a free, open-source, 100% local desktop screen and camera recorder for **macOS 13 Ventura and later** (Universal app for both **Apple silicon** and **Intel** Macs). Record bug reports, product demos, and walkthroughs with a custom region selector, live camera bubble preview, on-screen drawing annotations, customizable global hotkeys, 60 fps hardware-accelerated capture, and a built-in non-destructive MP4 and GIF editor.

No accounts, no cloud uploads, no telemetry, and zero network calls — everything stays on your Mac.

---

## Downloads & Documentation

- **[Download Installer (`.dmg`)](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.0-universal.dmg)** — 1-click universal macOS disk image (`v1.1.0`)
- **[Download App Archive (`.zip`)](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.0-universal.zip)** — 1-click universal macOS zip archive (`v1.1.0`)
- **[Live Website & Interactive Docs](https://smedikon.github.io/QuickCast_Mac/)** — download QuickCast, copy install commands, preview the workbench, and browse workflows
- **[Full User Guide (`docs/DOCUMENTATION.md`)](docs/DOCUMENTATION.md)** — screenshots of every view, architecture and workflow diagrams, macOS permissions walkthrough, feature reference, and usage playbooks
- **[Design System (`DESIGN.md`)](DESIGN.md)** & **[Contributing Guide (`CONTRIBUTING.md`)](CONTRIBUTING.md)** & **[MIT License](LICENSE)**

---

## What's New in v1.1.0

1. **Custom Region Capture**: Choose **Full Display**, **App Window**, or **Region** on the capture deck to drag-select any area of your screen with live width and height dimensions (`Esc` to cancel, Enter or mouse release to confirm).
2. **Live Pre-Recording Camera Bubble Preview**: Turning Camera **ON** opens the draggable circular webcam bubble right away so you can frame and position it before pressing Record, and keeps its exact position when recording begins.
3. **Customizable Global Hotkeys**: Rebind Start/Stop, Pause/Resume, and Chapter Marker shortcuts in **Settings** with conflict detection and one-click **Reset Defaults**.
4. **60 fps & VideoToolbox Hardware Encoding**: Switch between **30 fps** and **60 fps** right on the recording deck, and choose **Auto (VideoToolbox)** hardware encoding or **CPU** software encoding in **Settings** with automatic fallback if hardware encoding is unavailable.
5. **On-Screen Annotations While Recording**: Toggle **Draw** on the floating control bar to sketch directly over your screen with **Pen**, **Arrow**, or **Box** (persistent until cleared), or enable **Laser Fade** for strokes that fade out automatically. Includes **Undo**, **Clear**, and `Esc` (or clicking **Draw** again) to return to click-through mode.
6. **Editor & Library Upgrades**:
   - **Audio Waveform & Hover Timecode**: See audio amplitude peaks directly on the timeline and hover anywhere to preview the exact timestamp.
   - **Unsaved-Edits Guard**: Prompts for confirmation before leaving the Editor if you have unexported trims, cuts, or blur regions.
   - **Interactive Blur Move & Resize**: Drag to reposition or resize placed blur boxes directly on the video preview.
   - **Save Folder Auto-Sync & Import MP4**: Automatically discovers existing `.mp4` files in your Save Folder, plus an **Import MP4** button and drag-and-drop `.mp4` support into the Library and Editor.

---

## Visual Overview

| Main Capture Workbench (Idle) | Live Recording State |
| :---: | :---: |
| ![QuickCast Main Window](docs/screenshots/main-window-idle.png) | ![QuickCast Recording State](docs/screenshots/main-window-recording.png) |

| Non-Destructive Editor (Waveform, Trim, Cuts & Blur) | Floating Control Bar |
| :---: | :---: |
| ![QuickCast Editor View](docs/screenshots/editor-view.png) | ![QuickCast Floating Control Bar](docs/screenshots/floating-controlbar.png) |

### Local Architecture

![QuickCast Local Architecture Diagram](docs/diagrams/architecture.svg)

---

## Installation

### Option 1: 1-Click Direct Download (`.dmg` or `.zip`)

- **Disk Image**: [Download `QuickCast-1.1.0-universal.dmg`](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.0-universal.dmg), double-click to mount, and drag **QuickCast** into **Applications**.
- **Zip Archive**: [Download `QuickCast-1.1.0-universal.zip`](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.0-universal.zip), double-click to extract, and move **QuickCast.app** into **Applications**.

### Option 2: Homebrew

Installs `QuickCast.app` into `/Applications`, clears Gatekeeper quarantine automatically, and supports `brew upgrade`:

```bash
brew tap smedikon/tap
brew trust smedikon/tap
brew install --cask smedikon/tap/quickcast
```

### Option 3: One-Line Terminal Installer

Downloads the latest universal release `.dmg`, verifies its checksum, installs into `/Applications`, and launches QuickCast:

```bash
curl -fsSL https://raw.githubusercontent.com/smedikon/QuickCast_Mac/main/install.sh | bash
```

### First-Open Steps for Manual Downloads

- **If built with a Developer ID certificate and notarized**: Double-click **QuickCast** in **Applications** normally.
- **If using the community ad-hoc signed release**: macOS Gatekeeper will warn the first time you open it:
  1. Open **Finder → Applications**.
  2. **Right-click** (or **Control-click**) **QuickCast.app** and choose **Open**.
  3. Click **Open** in the confirmation dialog. *(If macOS still blocks it, open **System Settings → Privacy & Security**, scroll down to Security, click **Open Anyway**, and authenticate.)*
  4. After this one-time step, QuickCast opens normally with a double-click.

---

## macOS Permissions Walkthrough

On first launch, QuickCast opens the **macOS Permissions Check** panel automatically (reopen anytime from **Permissions** in the header or **Settings**):

![QuickCast Permissions Panel](docs/screenshots/permissions-modal.png)

1. **Screen Recording** — `System Settings → Privacy & Security → Screen Recording`  
   Toggle **QuickCast** **ON**. macOS typically requires quitting and reopening an app after enabling Screen Recording; QuickCast detects this and offers a **Relaunch QuickCast** button.
2. **Camera** — `System Settings → Privacy & Security → Camera`  
   Used for the optional circular webcam bubble and live pre-recording preview. If denied, screen-only recording still works.
3. **Microphone** — `System Settings → Privacy & Security → Microphone`  
   Used for voice narration and the 3-second **Test my setup** check. If denied, silent screen recording still works.
4. **Accessibility** (Optional) — `System Settings → Privacy & Security → Accessibility`  
   Needed only if you turn on **Click highlights** or **Keystroke overlay** during tutorials.

---

## Usage Guide

- **Presets & Frame Rate**: Pick **Bug report**, **Tutorial / how-to**, or **Quick share** in one click, or save your own custom preset. Toggle **30 fps / 60 fps**, webcam bubble size (`S` / `M` / `L`), mirror flip, countdown, click ring, or keystroke overlay.
- **Region, Window, or Full Display**: Record an entire monitor, follow a single application window, or drag-select a custom screen region.
- **On-Screen Annotations**: During recording, click **Draw** on the floating control bar to sketch with **Pen**, **Arrow**, **Box**, or **Laser Fade**, **Undo** or **Clear**, and press `Esc` to return to normal clicking.
- **Case Naming & Sidecar Metadata**: Enter a ticket or project ID (such as `CASE-104892`) to name recordings `<ID> - QuickCast YYYY-MM-DD HHmm.mp4` with a matching `.txt` summary file.
- **Non-Destructive Editor**: Trim start/end handles, inspect the audio waveform and hover timecode, auto-trim silent pauses, drag and resize timed **Blur** boxes directly on the preview, manage chapter markers, and import or drag-and-drop external `.mp4` clips. QuickCast warns before discarding unsaved edits.
- **Instant `Cmd+V` File Paste**: Click **Copy video file** anywhere in QuickCast to place the `.mp4` file on the macOS clipboard, then press `⌘V` to paste it directly into chat apps, email, issue trackers, or Finder. You can also export **Standard HD MP4 (1080p)**, **Email MP4 (720p, under 10 MB)**, or **Animated GIF (up to 15s)**.

### Default Hotkey Reference

*(Global hotkeys can be customized in **Settings**.)*

| Shortcut | Action | Scope |
| :--- | :--- | :--- |
| `⌘ + ⇧ + R` | Start or Stop recording | Global (works in any app) |
| `⌘ + ⇧ + P` | Pause or Resume (single continuous MP4) | Global (works in any app) |
| `⌘ + ⇧ + M` | Drop a Chapter Marker | Global (works in any app) |
| `⌘ + ,` | Open Settings | In QuickCast |
| `⌘ + Q` | Quit QuickCast | In QuickCast |

---

## Performance & Privacy

- **Hardware-Accelerated Encoding**: Uses Apple **VideoToolbox** hardware encoding (`Auto`) for fast 30 fps and 60 fps MP4 exports, with automatic CPU fallback when needed.
- **Crash-Safe Local Recording**: Writes 1-second chunks safely to disk during capture so an unexpected interruption can be recovered on next launch.
- **100% Offline & Local**: Zero external servers, zero analytics, and no network connections.
- **Computer Audio**: Uses native macOS system audio capture on supported macOS versions, with automatic detection of the free **BlackHole** virtual audio driver as a fallback.

---

## Rebuilding from Source

Requirements: macOS with Xcode Command Line Tools, Node.js 20+, and `npm`.

```bash
npm install
npm run dist
```

- `npm install` builds the native macOS helper and caches universal `ffmpeg` binaries.
- `npm run dist` creates the universal `.dmg` and `.zip` release artifacts under `dist/`.
- `npm test` and `npm run test:acceptance` run the automated test suite.
