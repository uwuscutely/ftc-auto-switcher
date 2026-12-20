# FTC Auto Switcher 1.5.0 · Integrated USB

FTC Auto Switcher changes field cameras on FTC Live match starts and can cue the next loaded field after results are posted or three minutes after a match starts. It runs on the Windows x64 OBS PC and supports Blackmagic ATEM over USB or Ethernet, Bitfocus Companion, and a Monitor Only mode for rehearsal.

## Start the app

[Download the Windows x64 release](https://github.com/uwuscutely/ftc-auto-switcher/releases/tag/v1.5.0). Quit the older app from the tray first. Launch the Integrated portable EXE, or extract the entire Integrated fast-start ZIP and open **FTC Auto Switcher.exe**. USB-C control runs inside the application using a bundled library. The app loads it only when you connect in USB mode.

Settings are separate in **FTC-AutoSwitcher-Integrated-data**. To reuse settings, close both apps and copy the original **FTC-AutoSwitcher-data** folder beside the new EXE under that new name before the first run. Keep the original folder in place. Switching starts off.

## Set Up

1. Connect the OBS PC to the scoring LAN. Enter the **Scoring URL** and **Event Code** in the app.
2. Use **Monitor Only** during a rehearsal to confirm the field IDs reported by FTC Live.
3. Choose **ATEM USB-C**, **ATEM Ethernet**, or **Bitfocus Companion** and assign each field to its output. For an ATEM Mini Pro over USB-C, install [Blackmagic ATEM Switchers 11.0.1 software](https://www.blackmagicdesign.com/uk/developer/products/atem/sdk-and-software) on the OBS PC.
4. Select **Save & Connect**, verify both manual cuts in OBS, then select **Enable Switching**. Automatic switching starts off and requires you to enable it again after a connection drops.

## Project Docs

- [Operator setup and rehearsal guide](docs/setup.md)

- [Development, build, and test guide](docs/development.md)
- [FTC Live API specification excerpt](docs/openapi-spec.json)
- [Dependencies and upstream sources](DEPENDENCIES.md)
- [Project and release rules](AGENTS.md)
- [License](LICENSE)
