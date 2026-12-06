# QuickCast for macOS — User & Architecture Guide (`v1.1.1`)

> **100% Local, Zero-Network Screen & Camera Recorder for macOS 13+**  
> Universal app (`Apple silicon` + `Intel`) · 30 fps & 60 fps · VideoToolbox hardware acceleration · Non-destructive MP4 & GIF Editor  
> **Looking for Windows?** See **[QuickCast for Windows](https://github.com/smedikon/QuickCast)** ([Windows Docs](https://smedikon.github.io/QuickCast/)).

---

## Table of Contents

1. [Visual Interface Tour](#1-visual-interface-tour)
2. [Local Capture & Editing Pipeline](#2-local-capture--editing-pipeline)
3. [Installation & First-Open Steps](#3-installation--first-open-steps)
4. [macOS Permissions Walkthrough](#4-macos-permissions-walkthrough)
5. [v1.1.1 Feature Reference](#5-v111-feature-reference)
6. [5 Practical Workflows](#6-5-practical-workflows)
7. [Quick Reference & Output Specs](#7-quick-reference--output-specs)
8. [Keyboard Shortcuts & Troubleshooting](#8-keyboard-shortcuts--troubleshooting)

---

## 1. Visual Interface Tour

QuickCast uses a dark graphite console interface designed for clarity during recording and editing: stepped graphite surfaces divided by crisp hairline borders, warm amber for primary actions, cool blue for active hardware and source settings, and vermilion reserved strictly for live recording and **Stop**.

### Home Workbench (Idle State)

Three functional bays sit side-by-side in one instrument deck: **Transport & Tally Aperture** (left), **Full Display / App Window / Region Source Picker** (center), and **Microphone, Camera Bubble & Capture Aids** (right), followed by **Recording Presets** and **Recent Recordings** (which automatically syncs with your Save Folder and supports **Import MP4** and drag-and-drop).

![QuickCast Main Window Idle](screenshots/main-window-idle.png)

### Live Recording State, Camera Preview & Floating Control Bar

Turning **Camera** ON opens the draggable circular webcam bubble immediately on the home screen so you can frame and position it before pressing Record. Pressing **Start recording** keeps that bubble position, shifts the Tally Aperture to live `Recording` state with tabular elapsed time, and opens the always-on-top **Floating Control Bar** across full-screen apps—including **Draw** for live on-screen annotations.

![QuickCast Active Recording State](screenshots/main-window-recording.png)

![QuickCast Floating Control Bar](screenshots/floating-controlbar.png)

### Non-Destructive Lightweight Editor

Stopping a capture (or clicking or dropping any `.mp4` into **Recent recordings**) opens the Editor without modifying your original file. Inspect the **audio waveform** and **hover timecode**, drag trim handles, cut middle pauses, run **Auto-trim pauses**, drag and resize timed **Blur regions** directly on the video preview, edit **Chapter markers**, and export to **Standard HD MP4 (1080p)**, **Email MP4 (720p, under 10 MB)**, or **Animated GIF (up to 15s)**. An **unsaved-edits guard** warns before leaving if you have unexported changes.

![QuickCast Editor View](screenshots/editor-view.png)

### Permissions & Settings Panels

![QuickCast Permissions Panel](screenshots/permissions-modal.png)

![QuickCast Settings Panel](screenshots/settings-modal.png)

---

## 2. Local Capture & Editing Pipeline

Everything runs locally on your Mac—no external cloud servers, no telemetry, and zero network requests.

![QuickCast Local Architecture Diagram](diagrams/architecture.svg)

### Capture-to-Share Workflow

1. **Preset, Source & Frame Rate**: Pick a preset (`Bug report`, `Tutorial / how-to`, `Quick share`, or custom), choose **Full Display**, **App Window**, or **Region** (drag-select with live `W x H` dimensions), set **30 fps** or **60 fps**, and optionally preview your circular camera bubble or run the 3-second **Test my setup** check.
2. **Crash-Safe Capture & Live Annotations**: QuickCast composites your display, window, or cropped region with your camera bubble, optional click highlights, shortcut keystroke badges, and live **Draw** annotations (**Pen**, **Arrow**, **Box**, or **Laser Fade**), flushing 1-second chunks safely to disk so an unexpected interruption can be recovered on next launch.
3. **Hardware-Accelerated Finalization**: On **Stop**, QuickCast packages a standard MP4 using Apple **VideoToolbox** hardware encoding (`Auto`) with automatic CPU fallback when needed, embeds chapter markers, and writes a matching `.txt` sidecar file when a Case ID is entered.
4. **Non-Destructive Edit & `Cmd+V` File Paste**: Trim, cut pauses, or drag-and-resize timed blur boxes to export a new `- edited.mp4` or `- clip.gif`, or click **Copy video file** to paste (`⌘V`) the actual `.mp4` straight into chat apps, email, issue trackers, or Finder.

![QuickCast Capture to Share Workflow](diagrams/workflow.svg)

---

## 3. Installation & First-Open Steps

### Option 1: 1-Click Direct Download (Recommended)

- **Universal `.dmg` Installer**: [Download `QuickCast-1.1.1-universal.dmg`](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.1-universal.dmg) — double-click to mount and drag **QuickCast.app** into **Applications**.
- **Universal `.zip` Archive**: [Download `QuickCast-1.1.1-universal.zip`](https://github.com/smedikon/QuickCast_Mac/releases/latest/download/QuickCast-1.1.1-universal.zip) — double-click to extract and move **QuickCast.app** into **Applications**.

### Option 2: Homebrew Cask

```bash
brew tap smedikon/tap
brew trust smedikon/tap
brew install --cask smedikon/tap/quickcast
```

Installs directly to `/Applications`, clears Gatekeeper quarantine automatically, and supports `brew upgrade --cask quickcast`.

### Option 3: One-Line Terminal Installer

```bash
curl -fsSL https://raw.githubusercontent.com/smedikon/QuickCast_Mac/main/install.sh | bash
```

Fetches the latest universal `.dmg`, verifies its checksum, installs `QuickCast.app` to `/Applications`, clears quarantine, and opens the app.

### First-Open Steps for Manual Downloads

1. Open **Finder → Applications**.
2. **Right-click** (or **Control-click**) **QuickCast.app** → choose **Open**.
3. Click **Open** in the Gatekeeper dialog. *(If macOS still holds the block, open **System Settings → Privacy & Security**, scroll to Security, and click **Open Anyway**.)*
4. *(If built locally with a Developer ID certificate and notarized, QuickCast opens with a normal double-click.)*

---

## 4. macOS Permissions Walkthrough

| Permission | macOS System Settings Path | Required? | Fallback Behavior if Missing |
| :--- | :--- | :--- | :--- |
| **Screen Recording** | `System Settings → Privacy & Security → Screen Recording` | Required for video | App opens cleanly, highlights missing status, and links straight to the privacy pane. Shows **Relaunch QuickCast** when macOS requires a restart after toggling ON. |
| **Camera** | `System Settings → Privacy & Security → Camera` | Optional | Screen-only recording works normally with the camera bubble and live preview disabled. |
| **Microphone** | `System Settings → Privacy & Security → Microphone` | Optional | Silent screen recording (or computer-audio-only capture) works normally. |
| **Accessibility** | `System Settings → Privacy & Security → Accessibility` | Optional | Needed only for mouse click highlights and shortcut keystroke overlay; all other capture features work without it. |

---

## 5. v1.1.1 Feature Reference

- **Custom Region Capture**: Select **Region** in the capture source picker to open a full-screen selection overlay. Drag to frame any area while watching the live `W x H` readout, press `Esc` to cancel, or release/press `Enter` to confirm.
- **Live Pre-Recording Camera Bubble Preview**: Toggle **Camera** ON at any time on the home deck to immediately preview and drag the circular camera bubble into position before recording starts.
- **60 fps & VideoToolbox Hardware Encoding**: Toggle **30 fps** or **60 fps** on the home deck, and choose **Auto (VideoToolbox)** or **CPU** encoding in **Settings** (automatic CPU fallback ensures exports always succeed).
- **On-Screen Annotations While Recording**: Click **Draw** on the floating control bar to annotate live over your screen with **Pen**, **Arrow**, or **Box** (stays visible until cleared), or toggle **Laser Fade** for temporary pointer strokes that fade automatically. Use **Undo**, **Clear**, or press `Esc` (or click **Draw** again) to return to normal clicking.
- **Customizable Global Hotkeys**: Rebind **Start/Stop**, **Pause/Resume**, and **Chapter Marker** in **Settings** with conflict checking and a **Reset Defaults** button.
- **Editor Waveform, Hover Timecode & Unsaved-Edits Guard**: View audio amplitude peaks across the timeline, hover to inspect exact timestamps, and get a confirmation prompt before navigating away with unexported edits.
- **Interactive Blur Move & Resize**: Click **Draw blur region** and drag-and-drop handles directly on the video preview to reposition or resize blur boxes at any time.
- **Save Folder Auto-Sync & Import MP4**: QuickCast automatically syncs `.mp4` recordings found in your Save Folder and lets you import external `.mp4` files via **Import MP4** or drag-and-drop into the Library or Editor.
- **`Cmd+V` File Paste**: Click **Copy video file** on any clip or export to copy the `.mp4` file itself to the macOS clipboard for instant `⌘V` pasting into chat apps, email, issue trackers, or Finder.

---

## 6. 5 Practical Workflows

### Workflow 1: Bug Reproduction (`ISSUE-4821`)
1. Select the **Bug report** preset (switches to **App Window**, `1080p`, computer audio ON where available).
2. Pick the target application window (or switch to **Region** to isolate a specific panel).
3. Enter `ISSUE-4821` in **Case or project ID**, press `⌘⇧R`, reproduce the issue, and press `⌘⇧R` to stop.
4. Click **Copy video file** and press `⌘V` to paste straight into your issue tracker or chat, alongside the matching `.txt` metadata sidecar.

### Workflow 2: Guided Walkthrough with Pre-Positioned Camera & Live Annotations
1. Select **Tutorial / how-to** (full screen, camera bubble ON, click highlights ON, 3s countdown ON).
2. Drag the live camera bubble preview to the best corner before pressing Record.
3. During recording, click **Draw** on the floating bar to circle UI elements with **Box** or **Arrow**, or use **Laser Fade** to point while speaking, then press `Esc` to resume clicking.
4. Drop chapter markers with `⌘⇧M` at each step and rename them in the Editor.

### Workflow 3: Redacting Sensitive Data with Interactive Timed Blur
1. Open any recording in the **Editor** and use the **audio waveform** and **hover timecode** to locate the exact moment sensitive text appears.
2. Click **Draw blur region**, drag a box over the preview, and use the corner/edge handles to move or resize it.
3. Fine-tune **From** and **To** seconds and export **Standard HD MP4 (1080p)**—your original `.mp4` remains untouched.

### Workflow 4: Sub-10 MB Email Clip with Auto-Trim Pauses
1. In the Editor's **Cuts & auto-trim pauses** panel, set **Min pause (s)** to `1.5` and click **Auto-trim pauses**.
2. Review the detected silent intervals, click **Apply pauses as cuts**, and trim any extra intro/outro handles.
3. Click **Export Email MP4 (720p, under 10 MB)** to produce a compact clip sized to fit under `10 MB`.

### Workflow 5: Short Animated GIF for Documentation & Issue Comments
1. Import or open a clip in the **Editor** and drag the **Trim start** / **Trim end** handles so **Kept** duration is `≤ 15.0s`.
2. Click **Export Animated GIF (up to 15s)** to generate a `12 fps` palette-optimized `.gif` ready to drop into docs or issue comments.

---

## 7. Quick Reference & Output Specs

| Capability | QuickCast macOS Specification |
| :--- | :--- |
| **Output Format** | MP4 (H.264 + AAC 48 kHz, `30 fps` or `60 fps`, fast-start web playback) |
| **Hardware Encoder** | Apple VideoToolbox (`Auto`) with automatic CPU fallback |
| **Capture Modes** | Full Display, App Window, Custom Region (`W x H` drag-select) |
| **Live Annotations** | Pen, Arrow, Box, Laser Fade, Undo, Clear, `Esc` click-through toggle |
| **Case ID + Sidecar** | `<ID> - QuickCast YYYY-MM-DD HHmm.mp4` + `.txt` |
| **Default Save Folder** | `Movies/QuickCast` in your home folder (auto-synced) |
| **Editor Capabilities** | Waveform, Hover Timecode, Trim, Cuts, Auto-Trim Pauses, Interactive Move/Resize Blur, Chapters, GIF, Import/Drop MP4, Unsaved-Edits Guard |
| **Default Global Hotkeys** | `⌘⇧R` (Start/Stop), `⌘⇧P` (Pause/Resume), `⌘⇧M` (Marker) — customizable in Settings |

---

## 8. Keyboard Shortcuts & Troubleshooting

| Shortcut | Action | Works While Other Apps Are Focused? |
| :--- | :--- | :--- |
| `⌘ + ⇧ + R` | Start or Stop recording *(customizable)* | Yes |
| `⌘ + ⇧ + P` | Pause or Resume continuous MP4 *(customizable)* | Yes |
| `⌘ + ⇧ + M` | Drop a Chapter Marker *(customizable)* | Yes |
| `Esc` | Exit Draw mode (while recording) or cancel Region selection | When overlay is active |
| `⌘ + ,` | Open Settings | When QuickCast is focused |
| `⌘ + Q` | Quit QuickCast | When QuickCast is focused |

- **Screen Recording shows "Not Granted" after enabling in System Settings**: Quit and reopen QuickCast (or click **Relaunch QuickCast** on the Permissions panel).
- **Computer audio is silent on macOS 13 Ventura**: Install the free [BlackHole 2ch](https://existential.audio/blackhole/) virtual audio driver; QuickCast detects it automatically.
- **Rebuilding from source**: Run `npm install && npm run dist` (produces `dist/QuickCast-1.1.1-universal.dmg` and `.zip`). Run `npm test` and `npm run test:acceptance` to verify all automated checks.
