# QuickCast for macOS — Full User & Engineering Guide

> **100% Local, Zero-Network Screen & Camera Recorder for macOS 13+**  
> Universal binary (`Apple silicon` + `Intel`) · Bundled `ffmpeg` · Apple VideoToolbox hardware acceleration · MP4 (H.264 + AAC) + `.txt` sidecar metadata

---

## Table of Contents

1. [Visual Interface Tour](#1-visual-interface-tour)
2. [Architecture & Capture Pipeline](#2-architecture--capture-pipeline)
3. [Installation & Gatekeeper First-Open](#3-installation--gatekeeper-first-open)
4. [macOS Permissions Walkthrough](#4-macos-permissions-walkthrough)
5. [Feature Reference](#5-feature-reference)
6. [5 Engineering Playbooks (Visual Examples)](#6-5-engineering-playbooks-visual-examples)
1. [macOS Quick Reference & Output Specs](#7-macos-quick-reference--output-specs)
8. [Keyboard Shortcuts & Troubleshooting](#8-keyboard-shortcuts--troubleshooting)

---

## 1. Visual Interface Tour

QuickCast uses the **Console (`console: graphite`)** design system ([`DESIGN.md`](../DESIGN.md)): stepped dark graphite surfaces divided by `1px` seams, warm operator amber (`#E5AF36`) for primary actions, cool instrument blue (`#76B2F5`) for active hardware & source selection, and vermilion (`#F26457` / `#B42519`) reserved exclusively for live recording and **Stop**.

### Home Workbench (Idle State)

Three functional bays sit side-by-side in a single instrument deck: **Transport & Tally Aperture** (left), **Display / Window Source Picker** (center), and **Microphone, Camera Bubble & Capture Aids** (right), followed by the **Recording Presets** ledger strip and **Recent Recordings** archive.

![QuickCast Main Window Idle](screenshots/main-window-idle.png)

### Live Recording State & Floating Control Bar

Pressing **Start recording** (`⌘⇧R`) shifts the Tally Aperture to vermilion `Recording` state with live `Atkinson Hyperlegible Mono` tabular timecode (`00:42`), turns the primary CTA into **Stop recording**, and reveals **Pause (`⌘⇧P`)** and **+ Marker (`⌘⇧M`)**. Across full-screen apps, a draggable **Floating Control Bar** stays always on top—and is excluded from the recorded video via `setContentProtection(true)`.

![QuickCast Active Recording State](screenshots/main-window-recording.png)

![QuickCast Floating Control Bar](screenshots/floating-controlbar.png)

### Non-Destructive Lightweight Editor

Stopping a capture (or clicking any thumbnail in **Recent recordings**) opens the Editor without ever modifying your original `.mp4`. Drag trim handles, cut middle pauses, run **Auto-trim pauses**, draw timed **Blur regions**, edit **Chapter markers**, and export to Standard HD MP4 (`1080p`), Email MP4 (`720p < 10 MB`), or Animated GIF (`≤ 15s`).

![QuickCast Editor View](screenshots/editor-view.png)

### Permissions & Settings Panels

![QuickCast Permissions Panel](screenshots/permissions-modal.png)

![QuickCast Settings Panel](screenshots/settings-modal.png)

---

## 2. Architecture & Capture Pipeline

Everything runs locally inside the macOS app bundle—no external cloud servers, no telemetry, and CSP `connect-src 'none'` across all renderer views.

![QuickCast Local Architecture Diagram](diagrams/architecture.svg)

### Capture-to-Share Workflow & Optimizations

1. **Preset & Source Selection** (`Bug report`, `Tutorial / how-to`, `Quick share`, or custom team presets) with optional 3-second mic/camera self-test.
2. **Crash-Safe Capture**: The 30 fps offscreen `<canvas>` composites display/window video, circular webcam bubble, optional click-highlight rings, and shortcut keystroke pills while flushing 1-second `.webm` chunks through a serialized async `FileHandle.datasync()` queue to `.quickcast-temp/` without blocking the UI thread.
3. **Hardware-Accelerated Finalization & Recovery**: On **Stop**, bundled universal `ffmpeg` muxes H.264 (`avc1`, `yuv420p`) + AAC (`48 kHz`) MP4 using Apple **VideoToolbox** (`h264_videotoolbox` with `libx264` fallback), embeds `FFMETADATA1` chapters, and writes a matching `.txt` sidecar when an ID is entered. Force-quitting mid-capture offers one-click recovery on next launch.
4. **Non-Destructive Edit & Share**: Stream-copy or filter-graph re-encode into `- edited.mp4` / `- clip.gif`, with one-click macOS `NSPasteboard` file copy for direct `⌘V` pasting into Slack, Teams, Mail, or Finder.

![QuickCast Capture to Share Workflow](diagrams/workflow.svg)

---

## 3. Installation & Gatekeeper First-Open

### Option 1: Homebrew Cask (Recommended)

```bash
brew tap smedikon/tap
brew trust smedikon/tap
brew install --cask smedikon/tap/quickcast
```

Installs directly to `/Applications`, clears the ad-hoc Gatekeeper quarantine flag automatically, and supports `brew upgrade --cask quickcast`.

### Option 2: One-Line Terminal Installer

```bash
curl -fsSL https://raw.githubusercontent.com/smedikon/QuickCast_Mac/main/install.sh | bash
```

Fetches the latest GitHub release `.dmg`, verifies its SHA-256 checksum, installs `QuickCast.app` to `/Applications`, clears quarantine, and opens the app.

### Option 3: Manual `.dmg` Installer

1. Download **`QuickCast-1.0.0-universal.dmg`** from [GitHub Releases](../../releases) (or build locally via `npm run dist`).
2. Double-click the `.dmg` and drag **QuickCast.app** into **Applications** (standard drag-to-Applications, no admin rights required).
3. **First Open (Ad-Hoc Signed Build)**:
   - Open **Finder → Applications**.
   - **Right-click** (or **Control-click**) **QuickCast.app** → choose **Open**.
   - Click **Open** in the Gatekeeper dialog. *(If macOS Sequoia/Sonoma still holds the block, open **System Settings → Privacy & Security**, scroll to Security, and click **Open Anyway**.)*
   - *(Note: If rebuilt on a machine with a Developer ID Application certificate and Apple notary credentials, QuickCast opens with a normal double-click.)*

---

## 4. macOS Permissions Walkthrough

| Permission | macOS System Settings Path | Required? | Fallback Behavior if Missing |
| :--- | :--- | :--- | :--- |
| **Screen Recording** | `System Settings → Privacy & Security → Screen Recording` | Required for video | App opens cleanly, highlights missing status, and links straight to the privacy pane. Shows **Relaunch QuickCast** when macOS requires a restart after toggling ON. |
| **Camera** | `System Settings → Privacy & Security → Camera` | Optional | Screen-only recording works normally with the camera bubble disabled. |
| **Microphone** | `System Settings → Privacy & Security → Microphone` | Optional | Silent screen recording (or computer-audio-only capture) works normally. |

---

## 5. Feature Reference

- **Zero-Setup Home & 3s Self-Test**: Opens straight to your last-used setup. Click **Test my setup** in the header to record and immediately play back a 3-second mic + camera check before starting a long capture.
- **One-Click Presets & Custom Presets**:
  - **Bug report**: Single app window, `1080p`, computer audio ON where available, camera off.
  - **Tutorial / how-to**: Full display, circular camera bubble ON, mouse click-highlight ring ON, 3s countdown ON.
  - **Quick share**: `720p` compact MP4, camera off.
  - Click **Save current as preset** to persist custom configurations locally.
- **Content-Protected Camera Bubble & Control Bar**: Both overlay windows use `setContentProtection(true)` and `visibleOnAllWorkspaces`, so they stay visible while you switch Spaces or full-screen apps—yet never appear as stray artifacts in single-window captures.
- **Computer Audio + Graceful BlackHole Fallback**: Uses Chromium/Electron native macOS loopback (`MacLoopbackAudioForScreenShare` on macOS 14.2+). When unavailable, QuickCast automatically looks for a **BlackHole** virtual audio driver; if neither is present, it displays a clear note in Settings and records cleanly with microphone audio.
- **Case-Friendly Naming & Sidecar `.txt`**: Entering `ISSUE-4821` produces `ISSUE-4821 - QuickCast 2026-12-01 0640.mp4` plus a matching `.txt` sidecar containing Case ID, ISO timestamp, duration, captured app/window title, resolution, and chapter markers.

---

## 6. 5 Engineering Playbooks (Visual Examples)

### Playbook 1: Bug Reproduction (`ISSUE-4821`)
1. Select the **Bug report** preset (switches to **App Window**, `1080p`, computer audio ON where available).
2. Pick the target application window (moving/resizing the window mid-capture keeps recording cleanly; closing the window stops gracefully and saves what was captured).
3. Enter `ISSUE-4821` in **Case or project ID**, press `⌘⇧R`, reproduce the defect, and press `⌘⇧R` to stop.
4. Attach both `ISSUE-4821 - QuickCast ….mp4` and its `.txt` metadata sidecar to GitHub, Jira, or Linear—or click **Copy video file** and paste (`⌘V`) straight into Slack or Teams.

### Playbook 2: Team How-To Walkthrough with Camera Bubble & Chapters
1. Select **Tutorial / how-to** (full screen, camera bubble ON, click-highlight ring ON, 3s countdown ON).
2. Drag the camera bubble to any corner (`S` / `M` / `L` + Mirror flip). Optionally enable **Keys** under Capture aids to display shortcuts like `⌘S` and `⇧⌘P`.
3. Drop chapter markers with `⌘⇧M` at each workflow milestone, then rename them in the Editor before exporting.

### Playbook 3: Redacting Sensitive Tokens, URLs & PII with Timed Blur
1. Open any recording in the **Editor** and scrub to the moment sensitive data appears.
2. Click **Draw blur region**, drag a rectangle directly over the text or token in the preview stage, and fine-tune **From** / **To** seconds (multiple overlapping/sequential boxes supported).
3. Click **Export Standard HD MP4 (1080p)**—FFmpeg applies `boxblur` strictly inside that rectangle during `[From, To]` while keeping your original MP4 untouched.

### Playbook 4: Tight `<10 MB` Email Clip with Auto-Trim Pauses
1. In the Editor's **Cuts & auto-trim pauses** panel, set **Min pause (s)** to `1.5` and click **Auto-trim pauses**.
2. Review the detected silent intervals and total seconds saved, click **Apply pauses as cuts**, and trim any extra intro/outro handles.
3. Click **Export Email MP4 (720p, under 10 MB)**. QuickCast calculates bitrate headroom for the kept duration so the exported MP4 fits under `10 MB` (or warns upfront if the clip needs trimming shorter).

### Playbook 5: 10-Second Animated GIF for Pull Requests & Docs
1. In the Editor, drag the **Trim start** / **Trim end** handles so **Kept** duration is `≤ 15.0s`.
2. Click **Export Animated GIF (up to 15s)** to generate a `12 fps` palette-optimized `.gif` (`- clip.gif`) ready to drop straight into GitHub PRs, wikis, or issue comments.

---

## 7. macOS Quick Reference & Output Specs

| Capability | QuickCast macOS Specification |
| :--- | :--- |
| **Output Format** | H.264 (`avc1`, `yuv420p`) + AAC 48 kHz MP4 (`30 fps`, `+faststart`) |
| **Hardware Encoder** | Apple `h264_videotoolbox` with automatic `libx264` fallback |
| **Case ID + Sidecar** | `<ID> - QuickCast YYYY-MM-DD HHmm.mp4` + `.txt` |
| **Default Save Path** | `~/Movies/QuickCast` |
| **Presets** | Bug report, Tutorial / how-to, Quick share, Custom |
| **Capture Exclusion** | `NSWindow.sharingType = .none` (`setContentProtection(true)`) |
| **System Audio** | Native macOS loopback (`14.2+`) + BlackHole fallback |
| **Editor Scope** | Trim, Cuts, Auto-trim pauses, Timed Blur, Chapters, GIF |
| **Global Hotkeys** | `⌘⇧R` (Start/Stop), `⌘⇧P` (Pause/Resume), `⌘⇧M` (Marker) |

---

## 8. Keyboard Shortcuts & Troubleshooting

| Shortcut | Action | Works While Other Apps Are Focused? |
| :--- | :--- | :--- |
| `⌘ + ⇧ + R` | Start or Stop recording | Yes |
| `⌘ + ⇧ + P` | Pause or Resume (single continuous MP4) | Yes |
| `⌘ + ⇧ + M` | Drop a Chapter Marker at current time | Yes |
| `⌘ + ,` | Open Settings | When QuickCast is focused |
| `⌘ + Q` | Quit QuickCast | When QuickCast is focused |

- **Screen Recording shows "Not Granted" after enabling in System Settings**: Quit and reopen QuickCast (or click **Relaunch QuickCast** on the Permissions modal).
- **Computer audio is silent on macOS 13**: Install the free [BlackHole 2ch](https://existential.audio/blackhole/) virtual audio driver; QuickCast detects it automatically.
- **Rebuilding from source**: Run `npm install && npm run dist` (produces `dist/QuickCast-1.0.0-universal.dmg`). Run `npm run test:acceptance` to run all automated FFmpeg, editor, blur, silence-trim, GIF, and crash-recovery checks.
