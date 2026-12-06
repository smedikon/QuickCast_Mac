# QuickCast for macOS — Moved to `smedikon/QuickCast`

> **Notice (v1.2.0+):** QuickCast for macOS and QuickCast for Windows have merged into a single unified repository at **[`smedikon/QuickCast`](https://github.com/smedikon/QuickCast)**!  
> - **Latest Releases & Downloads (v1.2.0+):** https://github.com/smedikon/QuickCast/releases/latest  
> - **Unified Website & Docs:** https://smedikon.github.io/QuickCast/  
> - **Homebrew:** `brew upgrade --cask smedikon/tap/quickcast` (now points to `smedikon/QuickCast`)  
> This repository is archived as read-only for historical `v1.0.x–v1.1.1` reference.

---

> **Looking for Windows?** Check out **[QuickCast for Windows](https://github.com/smedikon/QuickCast)** ([Windows Live Docs](https://smedikon.github.io/QuickCast/)).

**QuickCast** (`v1.1.1`) is a free, open-source, 100% local desktop screen and camera recorder for **macOS 13 Ventura and later** (Universal app for both **Apple silicon** and **Intel** Macs). Record bug reports, product demos, and walkthroughs with a custom region selector, live camera bubble preview, on-screen drawing annotations (4 colors + Laser Fade), customizable global hotkeys, 60 fps hardware-accelerated capture, and a built-in non-destructive MP4 and GIF editor.

No accounts, no cloud uploads, no telemetry, and zero network calls — everything stays on your Mac.

---

## Downloads & Documentation

- **[Download Installer (`.dmg`)](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.1-universal.dmg)** — 1-click universal macOS disk image (`v1.1.1`)
- **[Download App Archive (`.zip`)](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.1-universal.zip)** — 1-click universal macOS zip archive (`v1.1.1`)
- **[Live Website & Interactive Docs](https://smedikon.github.io/QuickCast_Mac/)** — download QuickCast, copy install commands, preview the workbench, and browse workflows
- **[Full User Guide (`docs/DOCUMENTATION.md`)](docs/DOCUMENTATION.md)** — screenshots of every view, architecture and workflow diagrams, macOS permissions walkthrough, feature reference, and usage playbooks
- **[Design System (`DESIGN.md`)](DESIGN.md)** & **[Contributing Guide (`CONTRIBUTING.md`)](CONTRIBUTING.md)** & **[MIT License](LICENSE)**

---

## What's New in v1.1.1

1. **Custom Region Capture**: Choose **Full Display**, **App Window**, or **Region** on the capture deck to drag-select any area of your screen with live width and height dimensions (`Esc` to cancel, Enter or mouse release to confirm).
2. **Live Pre-Recording Camera Bubble Preview**: Turning Camera **ON** opens the draggable circular webcam bubble right away so you can frame and position it before pressing Record, and keeps its exact position when recording begins.
3. **Customizable Global Hotkeys**: Rebind Start/Stop (`Cmd+Shift+R`), Pause/Resume (`Cmd+Shift+P`), Chapter Marker (`Cmd+Shift+M`), and Draw Mode (`Cmd+Shift+D`) shortcuts in **Settings** with conflict detection and **Reset Defaults**.
4. **60 fps & VideoToolbox Hardware Encoding**: Switch between **30 fps** and **60 fps** right on the recording deck (or set your default in Settings), and choose **Auto (VideoToolbox)** hardware encoding or **CPU** software encoding with automatic fallback.
5. **On-Screen Annotations While Recording**: Press `Cmd+Shift+D` or click **Draw** on the floating control bar to open the bottom annotation toolbar with **Pen**, **Arrow**, **Box**, **4 color swatches** (Amber, Red, Blue, White), **Laser Fade** auto-fading strokes, **Undo**, **Clear**, and **Done (`Esc`)**.
6. **Editor, Library & Welcome Guide Upgrades**:
   - **Audio Waveform & Hover Timecode**: See audio amplitude peaks directly on the timeline and hover anywhere to preview the exact timestamp.
   - **Set In / Set Out & Copy File Path**: Stamp Cut Start/End directly from the playhead, or copy the `.mp4` path straight from the Editor header.
   - **Interactive Blur Move & Resize + Unsaved Guard**: Drag to reposition or resize placed blur boxes on the preview, with confirmation before leaving unexported edits.
   - **Save Folder Sync & Import MP4**: Click **Sync & Refresh** or **Import MP4** (or drag-and-drop `.mp4` files into Library/Editor), plus a dismissible 3-step **Welcome guide** and live filename preview.

---

## Visual Overview

**Main Capture Workbench**

![QuickCast Main Window](docs/screenshots/main-window-idle.png)

<details>
<summary>View more screenshots (Live Recording, Editor, Floating Control Bar, Permissions, Settings)</summary>

**Live Recording State**
![QuickCast Recording State](docs/screenshots/main-window-recording.png)

**Non-Destructive Editor (Waveform, Trim, Cuts &amp; Blur)**
![QuickCast Editor View](docs/screenshots/editor-view.png)

**Capture-Excluded Floating Control Bar**
![QuickCast Floating Control Bar](docs/screenshots/floating-controlbar.png)

**Settings &amp; Global Hotkeys**
![QuickCast Settings Panel](docs/screenshots/settings-modal.png)

</details>

### Local Architecture

![QuickCast Local Architecture Diagram](docs/diagrams/architecture.svg)

---

## Installation

### Option 1: 1-Click Direct Download (`.dmg` or `.zip`)

- **Disk Image**: [Download `QuickCast-1.1.1-universal.dmg`](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.1-universal.dmg), double-click to mount, and drag **QuickCast** into **Applications**.
- **Zip Archive**: [Download `QuickCast-1.1.1-universal.zip`](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.1-universal.zip), double-click to extract, and move **QuickCast.app** into **Applications**.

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
