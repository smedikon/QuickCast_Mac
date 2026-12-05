# Design: QuickCast for macOS

The locked design system for QuickCast. Every screen, editor view, floating overlay, and dialog draws exclusively from `src/renderer/tokens.css`.

## System
- **Theme**: Hallmark **Console** (`console: graphite`, `genre: modern-minimal`, `posture: restrained`)
- **Surface Mode**: `Operate` (precision desktop capture & editing instrument)
- **Theme Rationale**: QuickCast is a local capture, reproduction, and trimming instrument used by engineers. `Console` models the UI as a calibrated darkroom/lab instrument: three stepped neutral-cool graphite surfaces separated by crisp `1px` seams, warm operator amber for the primary action, cool instrument blue for active capture state, vermilion strictly for live recording and Stop, **Host Grotesk** for human-readable hierarchy, and **Atkinson Hyperlegible Mono** with tabular numerals for every measured readout (timecodes, durations, resolutions, file sizes, paths).

## Color Tokens (`src/renderer/tokens.css`)
All foreground/background pairs meet WCAG AA (`>= 4.5:1` body/labels, `>= 3.0:1` UI borders & large display text):

| Token | Value | Role |
|---|---|---|
| `--color-paper` | `#0F1115` | Application background ground |
| `--color-paper-2` | `#16191F` | Primary panel & header surface |
| `--color-paper-3` | `#090B0E` | Recessed inset well (tally aperture, video stage, inputs, meters, thumbs) |
| `--color-paper-hover` | `#1E232C` | Interactive control hover step |
| `--color-ink` | `#ECEEF2` | Primary headings & foreground (`16.27:1` on `paper`, `15.15:1` on `paper-2`) |
| `--color-ink-2` | `#C4C9D3` | Body copy & secondary readouts (`10.60:1` on `paper-2`) |
| `--color-muted` | `#9BA2B0` | Labels, helper text, placeholders (`6.86:1` on `paper-2`, `7.68:1` on `paper-3`) |
| `--color-rule` | `#2B303B` | `1px` structural panel seam |
| `--color-rule-2` | `#5E6778` | Interactive control & input border (`3.09:1` on `paper-2`, `3.46:1` on `paper-3`) |
| `--color-accent` | `#E5AF36` | Primary operator action fill (Start recording, primary export, confirm) |
| `--color-accent-hover` | `#F0BE4F` | Primary operator hover fill |
| `--color-accent-ink` | `#181104` | Dark ink on `--color-accent` (`9.38:1`) |
| `--color-accent-soft` | `#2E2410` | Subtle warm amber tint for paused / warning callouts (`7.64:1` with `--color-accent`) |
| `--color-cool` | `#76B2F5` | Active instrument state & selection border (`7.93:1` on `paper-2`) |
| `--color-cool-soft` | `#152538` | Active instrument selection tint (`6.99:1` with `--color-cool`) |
| `--color-ok` | `#57C885` | Granted permission / verified indicator (`7.60:1` on `--color-ok-soft`) |
| `--color-ok-soft` | `#11261B` | Granted badge well |
| `--color-bad` | `#F26457` | Live recording tally LED & alert text (`5.56:1` on `--color-bad-soft`) |
| `--color-bad-soft` | `#2B1413` | Live recording status well |
| `--color-rec-fill` | `#B42519` | Active Stop recording button fill |
| `--color-rec-hover` | `#9E1F14` | Active Stop recording button hover fill |
| `--color-rec-ink` | `#F4F6F9` | Ink on Stop button (`6.03:1` resting, `7.29:1` hover) |
| `--color-focus` | `#E5AF36` | Instant `:focus-visible` `2px` outline |
| `--color-backdrop` | `rgba(6, 8, 11, 0.78)` | Modal overlay scrim |

## Type Scale
- **Display & UI Face (`--font-display` / `--font-body`)**: `"Host Grotesk"` (self-hosted `.woff2`, fallback `-apple-system, BlinkMacSystemFont, sans-serif`)
  - Window / Modal Title (`--text-lg`): `18px`, weight `500`, tracking `-0.02em`, line-height `1.2`
  - Section Title (`--text-md`): `15px`, weight `500`, tracking `-0.015em`, line-height `1.3`
  - Body & Controls (`--text-base`): `13px`, weight `400`/`500`, line-height `1.45`, sentence case (zero uppercase tracking on labels)
  - Helper / Secondary (`--text-sm`): `12px`, weight `400`/`500`, line-height `1.4`, `--color-muted`
  - Micro Caption / Keycap (`--text-xs`): `11px`, weight `500`
- **Measured Face (`--font-mono`)**: `"Atkinson Hyperlegible Mono"` (self-hosted `.woff2`, `font-variant-numeric: tabular-nums`)
  - Primary Tally Timecode (`--text-timecode`): `30px`, weight `500`, line-height `1.0`, tabular-nums
  - Control Bar & Editor Timecode (`--text-mono-lg`): `14px`, weight `500`, tabular-nums
  - Durations, Sizes, Resolutions, Paths (`--text-mono-sm`): `12px`, weight `400`/`500`, tabular-nums

## Spacing Rhythm
`4px` base unit (`--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`, `--space-8: 32px`):
- Tight control clusters: `8px` (`--space-2`)
- Bay / section internal padding: `16px` (`--space-4`) to `20px` (`--space-5`)
- Section vertical separation: `24px` (`--space-6`) to `32px` (`--space-8`) (more space above headings than below)

## Corner Radii, Rules & Shadows
- **Panels & Dialogs**: `--radius-panel: 10px`, `1px solid var(--color-rule)`, `--shadow-panel: none` (flat stepped surfaces divided by hairline seams)
- **Buttons, Inputs, Selects**: `--radius-control: 6px`, `1px solid var(--color-rule-2)`
- **Chips & Keycaps**: `--radius-chip: 4px`
- **Floating Desktop Overlays (`controlbar`, `bubble`, `countdown`, modals)**: `--shadow-float: 0 12px 32px rgba(0, 0, 0, 0.55)`

## Controls & Motion
- **Primary Action**: `--color-accent` fill with `--color-accent-ink`, height `44px` (Record) or `34px` (form primary), switching to `--color-rec-fill` + `--color-rec-ink` when active.
- **Secondary Action**: `--color-paper-2` with `1px solid var(--color-rule-2)`, stepping to `--color-paper-hover` on hover.
- **Quiet / Ghost Action**: transparent with `1px solid transparent`, stepping to `--color-paper-hover` on hover.
- **Focus**: instant `2px solid var(--color-focus)` (`outline-offset: 2px`) via `:focus-visible`.
- **Motion**: `transform`, `background-color`, `border-color`, `color`, `opacity` only (`--dur-fast: 120ms`, `--ease-out: cubic-bezier(0.16, 1, 0.3, 1)`). Zero `transition: all`; full `@media (prefers-reduced-motion: reduce)` support.
