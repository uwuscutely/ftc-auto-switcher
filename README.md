# FTC Auto Switcher

FTC Auto Switcher changes field cameras on FTC Live match starts and can cue the next loaded field after results are posted or three minutes after a match starts. It runs on the Windows x64 OBS PC and supports Blackmagic ATEM over USB or Ethernet, Bitfocus Companion, and a Monitor Only mode for rehearsal.

## Download

Get the **Fast-Start ZIP** from the [latest release](https://github.com/uwuscutely/ftc-auto-switcher/releases/latest), extract it, and run `FTC Auto Switcher.exe`. Keep the extracted files together. The release also includes a single-file portable EXE that extracts when launched.

## Set Up

1. Connect the OBS PC to the scoring LAN. Enter the **Scoring URL** and **Event Code** in the app.
2. Use **Monitor Only** during a rehearsal to confirm the field IDs reported by FTC Live.
3. Choose **ATEM USB**, **ATEM Ethernet**, or **Bitfocus Companion** and assign each field to its output. For an ATEM Mini Pro over USB-C, install [Blackmagic ATEM Switchers 11.0.1 software](https://www.blackmagicdesign.com/uk/developer/products/atem/sdk-and-software) on the OBS PC.
4. Select **Save & Connect**, verify both manual cuts in OBS, then select **Enable Switching**. Automatic switching starts off and requires you to enable it again after a connection drops.

## Project Docs

- [Operator setup and rehearsal guide](docs/setup.md)

- [Development, build, and test guide](docs/development.md)
- [FTC Live API specification excerpt](docs/openapi-spec.json)
- [Dependencies and upstream sources](DEPENDENCIES.md)
- [Project and release rules](AGENTS.md)
- [License](LICENSE)
