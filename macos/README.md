# Exavier native teleprompter

This is the macOS development track, named **Exavier**. The GitHub repository stays cuebar. It adds the teleprompter to the existing
Vorssaint SwiftUI utility panel, not to a new Electron shell. The Windows and
macOS downloads on the public **v0.1.0** releases page are the earlier Electron
preview, not this native build. AppKit, SwiftUI menu panels and the host's
macOS services do not run on Windows.

## Where to find it

In the native host, open the menu-bar panel, choose **Utilities**, then
**Teleprompter**. It uses the same reorderable, hideable utility row as the
existing tools. Or search **Teleprompter** in the host's Command Bar.
No toolbar, settings screen, sidebar, or existing utility was replaced.

- Paste or type a script. Use **… → Import Script** for UTF-8 Markdown/text or
  a multi-page Textream file. Import appends pages unless the document is empty.
  **Export Textream File** saves the whole document as the upstream page array.
- Put stage directions in `[brackets]`. They stay visible and do not take a
  spoken word. Hard line breaks are preserved.
- **Classic** uses the chosen pace and never opens a microphone.
  **Voice activated** advances only while the device detects sound, with a
  short hold for pauses. It can't distinguish your voice from background noise.
  **Word tracking** uses the Whisper Base English model, not Apple Speech or
  the Vosk model from the old preview. It works offline from the weights in
  the app bundle; there is no cloud mode. The reader adds short, nearby name
  hints, ignores isolated out-of-place words and doesn't jump backward when an
  interim result changes. Word tracking is English-only in this development
  version. Classic and Voice activated remain alternatives for other languages.
- **Start Reading** begins at the start of the selected page. **From Cursor**
  starts with the current or next spoken word. The settings menu controls the
  optional 3- or 5-second lead-in, text size, mirroring, and near-camera or
  floating placement.
- In the reader, use **Space** to start now or pause, **Left/Right** for
  sentences, **Shift + Left/Right** for words, **Home** to rewind, and **Esc** to
  return to the editor. The reader can stay visible behind another app's keyboard
  focus; these are local shortcuts, not a new global keyboard hook.

The teleprompter saves script pages and its preferences locally, unencrypted.
It doesn't store a transcript or copy of the audio, send speech to a service,
or run a remote director server. It turns its microphone off when paused,
finished, or closed. This does not change the host utilities' own permissions
or network behavior.

## Verify and build the development check

Use Swift 6.4, Python 3.12 or later, CMake 3.20 or later, and Xcode on macOS for the last command.
The local Swift package is independently testable without AppKit.

```sh
swift test --package-path macos
python3 macos/prepare.py --output macos/.stage/validation
python3 macos/smoke.py macos/.stage/validation
```

`prepare.py` fetches a pinned Git object and archives selected paths; it
doesn't execute a setup script from the other project. Give it `--host` with an
existing compatible Git repository for an offline preparation. Use a new
output directory for each preparation. The validation bundle is ad-hoc signed
and is **not** an installer, a distribution build, an Apple notarization, or
evidence that device permissions have been exercised. It runs a test entry
point compiled specifically for native window checks and doesn't start the
host's background utilities. The harness checks the isolated native reader
and then the full host, and captures sample-only AppKit frames. Use
`--focused` or `--full` to run only one route. This test bundle does not install the host's
privileged helper, Finder extension, or updater.

## Offline speech model

The build checks out [whisper.cpp v1.9.2](https://github.com/ggml-org/whisper.cpp/tree/306c88f4d1286aec1bf96e544632897886af5501)
and SHA-256-verifies the [57 MiB quantized Base English weights](https://huggingface.co/ggerganov/whisper.cpp/blob/fb5ed9369c26eaf08392504d8446da431e0fffb9/ggml-base.en-q5_1.bin).
No weights are stored in Git. Upstream [Whisper](https://github.com/openai/whisper)
code and weights are MIT-licensed; both notices are retained. The worker runs on
the CPU, warms once per read session, skips quiet input, and doesn't save raw
microphone data. Speech is gathered into briefly overlapping, bounded windows;
the minimum initial buffer is about 1.4 seconds, plus inference.

On a Linux Xeon cloud CPU using three threads, the exact worker made no word
errors on the upstream 22-word JFK recording or a separate 12-word synthetic
presenter clip, including a copy with added pink noise. The 4.24-second clips
decoded in 0.60–0.71 seconds after load; the 11-second sample decoded in 3.51
seconds. These are fixture results, not estimates for your Mac or a claim
about real microphones or all speakers. The Mac job also checks the exact worker
against the JFK fixture. Re-run the fixture test with `benchmark_whisper.py`.

## Stop/go checks before replacing the old preview

- Compare the same host revision and development build in light and dark mode:
  original menu panel arrangement, spacing and typography; reorder/hide/reset
  with the one new row; no movement in Settings or other utility panels.
- Open the editor from the menu and Command Bar. Try a dropped display and
  a secondary display, both a notch and no notch, and a fullscreen meeting.
  Verify the overlay doesn't make macOS switch spaces when unnecessary.
- With VoiceOver and the keyboard, verify focus order, labels, visible focus,
  Esc and permission-denial recovery. Verify no animation sweeps on seeks when
  Reduce Motion is on.
- With a physical microphone, check clear speech, background noise, accented
  speech, silence, device disconnect, and grant/deny/revoke on a signed build.
  Check that the microphone indicator goes out on pause, end and quit.
- Reopen script files including Japanese, emoji and RTL text; test wrapping at
  the minimum window size and verify Textream files round-trip.
- Review the upstream artwork, names, updater and helper identities before
  distribution. Finish release packaging under Exavier’s own identity and sign
  and notarize it separately. Do not represent it as an official upstream build.

## Sources and notices

Pinned [Vorssaint host](https://github.com/vorssaint/vorssaint-utils/tree/72f0b57494a87af5ddb699ee44ff2af1a16697eb)
(GPL-3.0-or-later) and [Textream](https://github.com/f/textream/tree/46d4c9fd2042a0e0a4c6d5e51cd0b05d7ae34b1a)
(MIT). The Textream MIT notice is retained in
[`licenses/Textream-MIT.txt`](../licenses/Textream-MIT.txt). The native
branch uses the existing Cuebar icon and separate bundle identity; pinned
upstream identities are not reused for publication. See [GPL](../LICENSE).
