# Development

## FTC Live 8.1.0 BIOBUZZ contract

The versioned API excerpt in `openapi-spec.json` defines `GET /api/v1/events/` → `{eventCodes:[...]}` and the WebSocket `/api/v2/stream/?code=…`. The excerpt contains the two endpoints and their referenced schemas from the FTC Live export. Obtain the full specification from the scoring host at `/openapi/?v=default`. Use a scoring LAN host for both endpoints.

The stream documents near real-time `MATCH_START` updates and millisecond timestamps. The `ApiV2Update` envelope contains `updateType`, `updateTime` and `payload`. The payload union discriminates on `type`, with `ApiV2UpdateMatchPayload` defining integer `field`, integer `number` and optional display `shortName`. The app routes by the integer `field`. The optional `fieldZero` setting accepts `ignore`, `first` or `second`. An alias resolves to the configured raw ID before match tracking. Replay protection records the received ID and the resolved ID before dispatch. A direct ID 0 cannot also be an alias. It checks the documented discriminator and does not infer field or tournament phase from the match number or name. It logs the received start payload in Monitor mode so operators can check the wire values.

The API documentation does not establish the physical field numbering, timestamp epoch/skew on this specific scoring build, actual qualification/elimination frames or replay behavior. The app interprets `updateTime` as Unix epoch milliseconds and accepts starts up to five seconds old and one second ahead, at least as recent as the newest accepted start on either field for this event, strictly newer than both the time switching was enabled and the last accepted timestamp for the same scoring origin, event and raw field. A fresh start with a newer timestamp can therefore switch again if the scorekeeper restarts a match. The guard is saved before any command. Events that arrive during another output are dropped and automatic switching turns off. These limits favor leaving the current picture up if delivery is ambiguous.

- [Companion HTTP Remote Control](https://github.com/bitfocus/companion/blob/main/docs/user-guide/5_remote-control/http-remote-control.md)
- [Companion endpoint implementation](https://github.com/bitfocus/companion/blob/main/companion/lib/Service/HttpApi.ts)
- [Sofie ATEM Connection](https://github.com/Sofie-Automation/sofie-atem-connection)

## Ceremony integration

The v2 match stream remains authoritative. Camera mappings use field IDs. For ceremony scheduling only, the operator's list uses explicit M and F labels from shortName. A number alone in the payload never determines tournament phase. Only a matching, fresh MATCH_POST following a tracked start may trigger a scheduled break.

The optional internal display socket at /stream/display/command/?code=… and its audience registration are based on the installed FTC Live 8.1.0 BIOBUZZ audience client. The application does not send scoring commands. Never print display payloads, which may include unrevealed recipients. Test SHOW_SELECTION, SHOW_AWARD and SHOW_ADVANCEMENT in Monitor Only on the deployed version. Initialization, stale and pre-connection frames are ignored. Receipt of a command does not guarantee the physical projector is showing it.

The local [OBS WebSocket v5 protocol](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md) runs over the existing ws dependency. Each request uses a bounded localhost session. GetSceneList reads available scenes and current Program. SetCurrentProgramScene runs only for a different requested scene. Authentication is session-only. Tests use tools/obs-fixture.cjs on a random loopback port.

## Build and test from source

On Windows x64 with Node.js 24 and npm, open PowerShell in this folder. Installation and packaging may download dependencies. Running the built app against the LAN does not require internet.

```powershell
npm ci
node node_modules/electron/install.js
npm test
npm start
```

For USB development or packaging, extract the Blackmagic ATEM Switchers SDK 11.0.1 and set the full path to its Windows IDL. The library build validates the interfaces it uses, generates COM declarations in native/bin, and compiles them with the Windows .NET Framework x64 C# compiler. The packaged app uses the Blackmagic 11.0.1 runtime for USB mode. [Blackmagic SDK and runtime downloads](https://www.blackmagicdesign.com/uk/developer/products/atem/sdk-and-software)

~~~powershell
$env:ATEM_SDK_IDL = 'C:\ATEM-SDK\Windows\include\BMDSwitcherAPI.idl'
npm run build:usb
~~~

Run npm run build:usb before trying USB mode with npm start. Packaging builds the library automatically. The app loads Ftc.Switcher.dll from a dedicated Electron utility process, through Microsoft's node-api-dotnet/net472 bridge. The Windows x64 bridge stays unpacked. The managed switcher assembly and its SHA-256 digest are bundled in app.asar. Only on USB connection, the app stages this library in a new session directory. The worker verifies it before loading and the parent removes the session files on worker exit. No download flags or system trust settings are changed. All SDK calls run on .NET MTA pool threads. Callbacks signal state changes. Control requests and program reads are serialized by the worker.

The project logo and tray icon can be regenerated on Windows with tools/build-brand.ps1.

To create the unsigned Windows x64 ZIP in `release/`:

```powershell
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
npm run build -- --config.npmRebuild=false --publish never
```

Version 1.7.0 passed 48 automated tests, covering simulated FTC payloads, replay and freshness handling, switching, mock scoring and Companion endpoints, the USB controller and its worker. A separate development check used a simulated mix/effects block with the managed switching logic to check Cut, Auto, BKGD rejection, program readback and cable loss.

The extracted ZIP passed the desktop test with internet download markers on all 591 files. Tests included mock OBS v5, an awards break, an early return, a simulated audience display, and the field 0 route with duplicate delivery, loopback servers, the offline Ethernet driver and the missing Blackmagic software path. To check this last path on a PC without the Blackmagic runtime, set $env:TEST_USB_MISSING_RUNTIME = '1' before running the harness. The app must remain disarmed and show setup guidance. Never point the harness at a live event.

Live scoring frames, field numbering, the ATEM Mini, a running Companion instance and the OBS video path still need a venue rehearsal. Confirm both physical field IDs and test the complete video path before enabling switching at an event.

## Repeat the desktop checks

Use a disposable copy of the extracted application folder in a fresh writable folder. In the source directory after installing dependencies, run the following with the path to that copy. The harness creates a temporary loopback scoring instance and mock Companion. It writes test settings beside the copy. Run hardware rehearsals separately.

~~~powershell
node tools/desktop-smoke.cjs "C:\test-copy\FTC Auto Switcher.exe"
~~~

For startup timing only, set `$env:TIMING_ONLY = '1'` first. The time covers process launch through the first check that the window shows Switching Off and the Connect control is enabled. The check interval is 125 milliseconds. Remove the variable for the full desktop test. Extract once before timing. Version 1.7.0 ships as a ZIP only.

## Windows performance review, version 1.1.0

| Launch package | Three launch-to-ready measurements (ms) | Median |
| --- | --- | --- |
| Original 1.0.0 single EXE | 10206, 10104, 10148 | 10148 ms |
| Revised 1.1.0 single EXE | 9840, 10158, 9891 | 9891 ms |
| Revised 1.1.0 extracted ZIP | 410, 185, 198 | 198 ms |

The extracted package started about 51 times faster than the original single EXE on this PC. This compares repeated launches with a local profile and excludes one-time ZIP extraction. The revised single EXE saves about 3% in this sample. Windows caching, antivirus and the operator PC can change the result.

Across 30 alternating loopback starts per version, median time from sending the scoring message to receiving the Companion POST was 3.20 ms in 1.0.0 and 2.69 ms in 1.1.0. The respective 95th percentiles were 5.01 and 3.38 ms. This short sample includes disk logging and replay persistence. It excludes physical network, ATEM processing and video latency. Run tools/cue-benchmark.cjs the same way as the desktop smoke test with a disposable app copy to repeat.

The review fixed delayed cross-field starts overriding newer cuts, enabled manual Companion cuts after disconnect, and acceptance of a truthy non-boolean verification flag when arming. Startup defers loading the ATEM and WebSocket libraries until connection. The window batches activity log rendering and skips redundant status and ATEM input updates. Replay state is still persisted before an automatic command. Both packaged forms passed the desktop test, including refusing a disconnected manual cut and loading and disconnecting the direct ATEM driver without hardware.
