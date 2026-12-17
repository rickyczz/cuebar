# Port and feature map

The two input projects use Swift and Apple frameworks. Cuebar ports core logic into shared ECMAScript modules, with one Electron desktop application, local data model, global reading shortcuts, and a native tray/menu-bar entry. This is not a launcher for two other apps.

| Area | Windows x64 and macOS (Apple silicon / Intel) in this preview | Scope difference |
| --- | --- | --- |
| Textream guidance | Classic 30–480 wpm, voice activity with hysteresis, offline English speech alignment, forward fuzzy matching and confirmation | Different speech engine. No additional model manager, Apple Speech, or cloud recognition. |
| Script navigation | In-editor and separate-window transport, sentence/word/screen navigation, seek, staged directions, CJK splitting and inferred RTL layout | No remote browser director, network mirroring or phone control. |
| Overlay | Floating, top-of-display bar, full-display reader, target display, configurable sizing, opacity, font, color and mirror axes | Simulated bar rather than a hardware notch integration. One external reader at a time. Capture protection is best effort. |
| Scripts | Textream page array round-trip; TXT, Markdown and PPTX notes import; notes and script export; local workspace backup/restore | No Keynote parsing or rich Markdown rendering. |
| Camera | Preview, microphone, WebM capture and manual save, without compositing prompt text | Desktop web camera, no iOS companion, no desktop/screen recording, image editor, or automatic cloud upload. |
| Timers | Tray launch, countdown, stopwatch and focus cycles; timer appears in the reader, reminders at completion | Uses a local session clock, not a system calendar service. |
| Snippets | Longest matching shortcut with delimiter, date/time/clipboard variables, reusable editor inserts | In-editor rather than system-wide injection. No global key logging. |
| Clipboard & shelf | Opt-in searchable, pinnable plain-text history (20 entries), one-click import, file shelf with reveal and script import | No capture by default, no image history, no tracking of unrelated apps, no persistent file indexing. |
| Utilities | Menu/tray, command palette, keep display awake, notebook, host-aware URL tracking cleanup, live CPU/memory history, disk and uptime | No per-app audio routing, hardware control, fan curves, process manipulation, window snapping, Finder/Dock mods, uninstallers or system-level input remapping. |
| Signing and distribution | ZIP packages built in a Linux cloud environment, ad-hoc signing on Mac only | No trusted signing identity, Apple notarization, automatic updates, App Store or Microsoft Store listing. |

## Code-level provenance

- `desktop/prompt.mjs` adapts Textream's Swift `VoiceActivityDetector`, `PromptNavigation`, `SpeechTextAlignment`, `PromptTextProcessor` and `PromptMatcher`. The matcher uses spoken-token offsets with partial-hypothesis replacement, rather than duplicating the full character-alignment engine.
- `desktop/imports.mjs` ports presentation-note extraction with XML body filtering, numerical ordering and slide relationships. `desktop/workspace.mjs` adds explicit validation and local workspace controls.
- `desktop/query-rules.mjs` contains URL rules extracted from Vorssaint's `URLCleaning.swift`. `python3 tools/port-rules.py /path/to/vorssaint-utils` regenerates them from the pinned revision. `desktop/utilities.mjs` adapts cleaning, snippet substitution and timer state transitions.
- `desktop/main.cjs`, `preload.cjs` and the studio/reader UI implement the shared desktop app. Camera and microphone requests occur only on user-initiated actions. App data and device APIs are restricted to the app’s own renderer windows.

