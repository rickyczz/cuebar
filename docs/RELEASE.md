# Preview release checklist

**0.1.0** was built in Linux. The headless desktop smoke test drives the app’s actual Electron entry point with an isolated user profile, synthetic microphone and camera. It exercises the floating reader’s play/pause/seek/stop path, the editor, timer, notes, snippet insertion, link cleaning, local persistence, voice gating, camera recording and initialization of the offline English speech engine. It does not validate recognition accuracy on a real speaker.

## Repeat the checks

- `npm ci`, `npm test`, `npm run prepareAssets`, `npm run smoke`. The smoke test writes screenshots into ignored `artifacts/`.
- Run the packaging commands in the README. Each package verifies its ZIP CRCs, native launcher, speech model and notices and emits an adjacent SHA-256 digest file. Runtime archives can be checked against `node_modules/electron/checksums.json`.
- Test both Mac architectures and Windows: open the extracted application, import a real Textream and PowerPoint example, grant then revoke mic/camera, try an external display and tray controls, replay a saved WebM, quit and check the mic/camera indicators turn off. Reopen and verify scripts, notes and settings. These checks remain **pending** until run on those devices.
- Before a stable release, sign and notarize with controlled identities, verify the signatures on the actual operating systems, review the feature comparison, run the smoke and device checks, and publish the complete matching sources beside the packages.

