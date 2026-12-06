# FTC Auto Switcher

FTC Auto Switcher runs on the Windows OBS PC and routes fresh FTC Live match starts to field cameras through direct ATEM control or Bitfocus Companion. Monitor Only lets the operator verify events without switching.

## Start here

For the quickest startup, extract the entire fast-start ZIP to a writable folder on the OBS PC and run `FTC Auto Switcher.exe`. Keep its files together. The single-file alternative is `FTC-AutoSwitcher-1.3.2-win-x64.exe`. The single-file launcher displays “Preparing the application files…” during extraction, then opens the control window. To carry over settings, close the old app and copy its `FTC-AutoSwitcher-data` folder beside the new EXE. It is a portable, unsigned Windows x64 app. Settings, the replay guard and activity logs live in `FTC-AutoSwitcher-data` beside the EXE. The window's close button hides it in the system tray. Use the tray menu to reopen, disable switching, or quit. Each launch starts with automatic switching off.

1. Connect the OBS PC's Ethernet to the scoring LAN, and keep Wi-Fi for internet. Enter the FTC Live scoring address, including its port if required, for example `http://192.168.1.100`. Use **Find Events** and select a code, or enter the code manually. Nothing is installed on the scoring PC. Event discovery runs only when you request it.
2. Choose **Monitor Only**, select **Save & Connect**, and coordinate a practice start on each physical field. In Activity, match each physical field to the raw `payload.field` in its `MATCH_START` message. The displayed defaults of 1 and 2 are placeholders. Enter the observed IDs and confirm the verification checkbox. Check that timestamps are consistent with the OBS PC and that the app doesn't report stale or clock mismatch on fresh starts. Sync both machines' clocks with the operators if needed. Rehearse eliminations if you will automate them.
3. Choose one output mode. For **ATEM Ethernet**, connect the ATEM Mini to Ethernet, enter its IP, and choose HDMI 1–4 per field. The ATEM talks control over Ethernet (UDP 9910), while USB-C delivers program video to the ATEM video capture source in OBS. For **ATEM USB**, follow the USB setup below and map both HDMI inputs. For **Bitfocus Companion**, enable its HTTP API, set its admin URL (usually `http://127.0.0.1:8000` when on the OBS PC), and assign the two buttons in Companion to switch the intended cameras. Enter each page, row and column. Page starts at 1 and the normal grid starts at row 0 and column 0. A Companion response confirms receipt of the button press. Verify the downstream result in OBS.
4. Select **Save & Connect**. Use **Cut to Field 1** and **Cut to Field 2** before going live. These are real switches in each live output mode and turn automatic switching off. In Monitor mode the buttons simulate a switch. Check the selected camera in OBS. When both mappings work, select **Enable Switching** and rehearse fresh starts from both fields. Use **Disable Switching** before taking over on the ATEM panel or in Companion.
5. Disconnect and reconnect scoring during rehearsal. The app reconnects with backoff and keeps automatic switching off until you enable switching again. An output failure also turns switching off. Check the log and test manually before enabling switching again. The app sends no fallback command. A command already sent may take effect after switching is disabled or a timeout.

If scoring can't connect, check that the OBS PC can reach FTC Live over wired Ethernet and that the event code is from that scoring instance. If the Ethernet ATEM stays offline, check the ATEM's network settings and that its Ethernet address is reachable from the OBS PC. Avoid overlapping Ethernet and Wi-Fi subnets if Windows starts sending local traffic via the wrong interface.

## ATEM USB Setup

1. Install [ATEM Switchers 11.0.1 software](https://www.blackmagicdesign.com/support/family/atem-live-production-switchers) on the Windows OBS PC. Connect one powered ATEM Mini with a USB-C data cable. Keep the PC connected to the scoring LAN. Unplug the ATEM Ethernet cable for the rehearsal.
2. Verify that ATEM Software Control can switch inputs over USB. Close it and check the ATEM capture source in OBS.
3. Choose **ATEM USB**, map each field to its HDMI input and select **Save & Connect**. Wait for **ATEM Connected**. Try both manual cuts while watching OBS. Press a physical panel button and verify the displayed program input follows.
4. Enable switching for a practice match. Unplug USB and verify switching turns off. After reconnect, verify the picture and enable switching again.

The helper uses USB-only discovery and the first mix/effects block. It starts only when the operator connects USB mode. OBS captures video independently. Simultaneous control and video capture on the original Mini still require a hardware rehearsal. [Blackmagic SDK Manual, Switcher Discovery](https://documents.blackmagicdesign.com/DeveloperManuals/ATEMSDKManual.pdf?_v=1793775610000#page=62)

## FTC Live 8.1.0 BIOBUZZ contract

The versioned API excerpt in `docs/openapi-spec.json` defines `GET /api/v1/events/` → `{eventCodes:[...]}` and the WebSocket `/api/v2/stream/?code=…`. The excerpt contains the two endpoints and their referenced schemas from the FTC Live export. Obtain the full specification from the scoring host at `/openapi/?v=default`. Use a scoring LAN host for both endpoints.

The stream documents near real-time `MATCH_START` updates and millisecond timestamps. The `ApiV2Update` envelope contains `updateType`, `updateTime` and `payload`. The payload union discriminates on `type`, with `ApiV2UpdateMatchPayload` defining integer `field`, integer `number` and optional display `shortName`. The app switches by the raw `field` only. It checks the documented discriminator and does not infer field or tournament phase from the match number or name. It logs the received start payload in Monitor mode so operators can check the wire values.

The API documentation does not establish the physical field numbering, timestamp epoch/skew on this specific scoring build, actual qualification/elimination frames or replay behavior. The app interprets `updateTime` as Unix epoch milliseconds and accepts starts up to five seconds old and one second ahead, at least as recent as the newest accepted start on either field for this event, strictly newer than both the time switching was enabled and the last accepted timestamp for the same scoring origin, event and raw field. A fresh start with a newer timestamp can therefore switch again if the scorekeeper restarts a match. The guard is saved before any command. Events that arrive during another output are dropped and automatic switching turns off. These limits favor leaving the current picture up if delivery is ambiguous.

- [Companion HTTP Remote Control](https://github.com/bitfocus/companion/blob/main/docs/user-guide/5_remote-control/http-remote-control.md)
- [Companion endpoint implementation](https://github.com/bitfocus/companion/blob/main/companion/lib/Service/HttpApi.ts)
- [Sofie ATEM Connection](https://github.com/Sofie-Automation/sofie-atem-connection)

## Build and test from source

On Windows x64 with Node.js 24 and npm, open PowerShell in this folder. Installation and packaging may download dependencies. Running the built app against the LAN does not require internet.

```powershell
npm ci
node node_modules/electron/install.js
npm test
npm start
```

For USB development or packaging, extract the Blackmagic ATEM Switchers SDK 11.0.1 and set the full path to its Windows IDL. The helper build validates the interfaces it uses, generates COM declarations in native/bin, and compiles them with the Windows .NET Framework x64 C# compiler. The packaged app uses the Blackmagic 11.0.1 runtime for USB mode. [Blackmagic SDK and runtime downloads](https://www.blackmagicdesign.com/uk/developer/products/atem/sdk-and-software)

~~~powershell
$env:ATEM_SDK_IDL = 'C:\ATEM-SDK\Windows\include\BMDSwitcherAPI.idl'
npm run build:usb
~~~

Run npm run build:usb before trying USB mode with npm start. Packaging builds the helper automatically.

To create an unsigned portable executable in `release/`:

```powershell
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
npm run build -- --config.npmRebuild=false --config.win.signAndEditExecutable=false
```

All sixteen automated tests passed on Windows. They exercise simulated FTC payloads, replay and freshness handling, output and monitor behavior, a loopback scoring WebSocket and mock discovery and Companion HTTP endpoints. USB tests exercise simulated readback, cable loss, reconnect, timeouts and missing-runtime feedback. Endpoint tests require loopback connections. The packaged EXE also passed a desktop smoke test covering event discovery, manual and automatic Companion presses, duplicate suppression and enabling and disabling switching with mock servers.

Live scoring frames, field numbering, the ATEM Mini, a running Companion instance and the OBS video path still need a venue rehearsal. Confirm both physical field IDs and test the complete video path before enabling switching at an event.


## Repeat the desktop checks

Use a disposable copy of the EXE (or the extracted application folder) in a fresh writable folder. In the source directory after installing dependencies, run the following with the path to that copy. The harness creates a temporary loopback scoring instance and mock Companion. It writes test settings beside the copy. Run hardware rehearsals separately.

~~~powershell
node tools/desktop-smoke.cjs "C:\test-copy\FTC Auto Switcher.exe"
~~~

For startup timing only, set `$env:TIMING_ONLY = '1'` first. The time covers process launch through the first check that the window shows Switching Off and the Connect control is enabled. The check interval is 125 milliseconds. Remove the variable for the full desktop test. The fast-start ZIP is the entire electron-builder `win-unpacked` directory zipped after building. Extract once before timing. Single-file EXEs extract their bundled runtime at launch.

## Windows performance review, version 1.1.0

| Launch package | Three launch-to-ready measurements (ms) | Median |
| --- | --- | --- |
| Original 1.0.0 single EXE | 10206, 10104, 10148 | 10148 ms |
| Revised 1.1.0 single EXE | 9840, 10158, 9891 | 9891 ms |
| Revised 1.1.0 extracted ZIP | 410, 185, 198 | 198 ms |

The extracted package started about 51 times faster than the original single EXE on this PC. This compares repeated launches with a local profile and excludes one-time ZIP extraction. The revised single EXE saves about 3% in this sample. Windows caching, antivirus and the operator PC can change the result.

Across 30 alternating loopback starts per version, median time from sending the scoring message to receiving the Companion POST was 3.20 ms in 1.0.0 and 2.69 ms in 1.1.0. The respective 95th percentiles were 5.01 and 3.38 ms. This short sample includes disk logging and replay persistence. It excludes physical network, ATEM processing and video latency. Run tools/cue-benchmark.cjs the same way as the desktop smoke test with a disposable app copy to repeat.

The review fixed delayed cross-field starts overriding newer cuts, enabled manual Companion cuts after disconnect, and acceptance of a truthy non-boolean verification flag when arming. Startup defers loading the ATEM and WebSocket libraries until connection. The window batches activity log rendering and skips redundant status and ATEM input updates. Replay state is still persisted before an automatic command. Both packaged forms passed the desktop test, including refusing a disconnected manual cut and loading and disconnecting the direct ATEM driver without hardware.

See [Dependency Inventory](DEPENDENCIES.md) for upstream sources, licenses and packaging advisories.
