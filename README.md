# Exavier

> **Native macOS development branch.** Exavier is the new native app name. The [native teleprompter notes](macos/README.md) cover the original Vorssaint shell, testing, and what is still pending. The downloads below refer to the earlier Electron preview.

A teleprompter and a set of presenter tools that share one desktop app. Write a script, start a timer, float the words above your camera, and save a rehearsal without burning the prompt into the video. Your script and speech stay on your computer.

**[Download the 0.1.0 public preview](https://github.com/rickyczz/cuebar/releases/tag/v0.1.0)** · [Feature comparison](docs/FEATURES.md) · [Build from source](#build-from-source) · [Licensing](licenses/NOTICES.md)

![Cuebar script editor, stage cues, playback controls and reader setup](docs/studio.png)

## Install a preview

| File in Releases | Use it on |
| --- | --- |
| `Cuebar-0.1.0-Windows-x64.zip` | Windows x64. Extract the entire ZIP and open `Cuebar/Cuebar.exe`. Keep its supporting files together. |
| `Cuebar-0.1.0-macOS-arm64.zip` | Apple silicon (M-series) Mac. Extract the ZIP and move `Cuebar.app` to Applications. |
| `Cuebar-0.1.0-macOS-x64.zip` | Intel Mac. Extract the ZIP and move `Cuebar.app` to Applications. |

These packages were assembled on Linux with verified Electron 45.8.1 runtimes. **Windows is unsigned; the Mac apps are ad-hoc signed, not Apple Developer ID signed or notarized.** Your operating system may block them. Do not disable security protections. Review the source or build locally when appropriate. No live Windows or macOS hardware tests have been completed. Verify the download against `SHA256SUMS.txt` using `Get-FileHash` on Windows or `shasum -a 256` on macOS.

## First take

1. Replace the example, import a `.txt`, `.md`, `.textream` or PowerPoint `.pptx` with presenter notes, or turn a scratchpad note into a page. Put stage directions in square brackets: `[look at camera]`. They stay visible but do not consume spoken words.
2. Pick **Classic** (fixed speed), **Voice activated** (sound threshold with a short pause buffer) or **Word tracking** (offline US English recognition). Classic never needs a microphone. Voice activation detects level, not a particular speaker.
3. Choose a floating, top-bar or full-screen reader, display, text size and highlight. Press the round play button for an in-editor preview or **Start reading** for the separate window. Click a word to seek. Use **Timer** for a countdown, focus cycle or stopwatch in the overlay.
4. For a rehearsal, enable the camera, start recording with the mic and then open the reader. Stop recording and **Save WebM** before leaving. Takes are held in memory until saved; a new take replaces the last one. Limit: about 200 MiB per take.
5. The tray/menu bar gives quick access to reading, the timer, notebook and system readings. **Preferences** includes workspace backup/restore and shortcuts.

| In the separate reader | Action |
| --- | --- |
| Space / Esc | Play or pause / end |
| Left or Right / Shift + Left or Right | Sentence / word |
| Up or Down / M | Change speed / mirror |
| Page Up or Page Down / Home | Move a screen / jump to start |
| Ctrl+Alt (or ⌘⌥) + Space / Left / Right / Esc | Global controls while the reader is open |

## Privacy and limits

- No account, telemetry, automatic update feed or remote-control server. Local Vosk is packaged with the builds. No audio is sent to a speech API. Do not use the capture-protection toggle as a guarantee that the reader is hidden from screen sharing.
- Scripts, notes and snippets autosave unencrypted in the local application profile. Exported backups contain their contents. File-shelf references and clipboard history are session-only. Clipboard history is off by default. Enabling it can capture sensitive data; turn it off to clear. Local `{{clipboard}}` snippets read text explicitly when expanded.
- Up to 500 script pages and 250,000 characters per page, subject to the workspace size cap. Maximum import size: 32 MiB. Only speaker notes are imported from PowerPoint. Textream export contains page text, not page names.
- This is a port of the presenter workflow and selected desktop utilities, **not** both upstream apps in their entirety. [What was ported and what was not](docs/FEATURES.md).

## Build from source

Use Node.js 24, npm, Python 3.10+ and an internet connection during setup. Python must be accessible as `python` on Windows or `python3` on macOS/Linux, or set `PYTHON`. The asset step retrieves and SHA-256 verifies the small English speech model. After preparation the app runs offline.

```sh
npm ci
npm test
npm run prepareAssets
npm run smoke
npm start
```

Run a single packaging command for the intended target. Artifacts appear in `dist/`. A local Mac build uses Apple's `codesign` for an ad-hoc signature. For cross-packaging a Mac preview from Linux, set `RCODESIGN` to the verified `rcodesign` executable from apple-codesign 0.29.0. Optional: point `ELECTRON_ZIP_DIR` at an offline directory of official Electron archives with their original filenames.

```sh
npm run pack -- win32 x64
npm run pack -- darwin arm64
npm run pack -- darwin x64
```

See [verification and release checks](docs/RELEASE.md). This release does not install any GitHub workflow or request workflow permissions.

## Sources and license

A new cross-platform Electron interface and device layer combine code ported from [Textream](https://github.com/f/textream) (MIT) and [Vorssaint Utils](https://github.com/vorssaint/vorssaint-utils) (GPL-3.0-or-later). These are independent desktop builds, not official builds of either project. See [notices, changes and pinned upstream revisions](licenses/NOTICES.md). The combined program is distributed under [GPL-3.0-or-later](LICENSE), without warranty. Original notices and third-party licenses are retained.
