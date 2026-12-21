# FTC Auto Switcher 1.7.0

FTC Auto Switcher changes field cameras on FTC Live match starts and can cue the next loaded field after results are posted or three minutes after a match starts. It runs on the Windows x64 OBS PC and supports Blackmagic ATEM over USB or Ethernet, Bitfocus Companion, and a Monitor Only mode for rehearsal.

## Download and run

[Download the Windows x64 ZIP](https://github.com/uwuscutely/ftc-auto-switcher/releases/download/v1.7.0/FTC-AutoSwitcher-1.7.0-win-x64.zip). Extract it once to a local folder. Run **FTC Auto Switcher.exe** there every time. Keep the extracted files together.

To upgrade, quit the previous version from the tray and copy its **FTC-AutoSwitcher-Integrated-data** folder beside the new EXE before first launch. For versions earlier than 1.5, copy **FTC-AutoSwitcher-data** and name the copy **FTC-AutoSwitcher-Integrated-data**.

## Awards and alliance selection

Expand **Awards & Alliance Selection** to configure playoff breaks, the center camera and two local OBS Program scenes. The NYC example uses M8, M9 and M10. Follow the FTC Live display for unscheduled presentations, or start one manually. A fresh match start returns to match coverage. These features are opt-in. [Setup and rehearsal](docs/setup.md#awards-and-alliance-selection).

## Finals reported as field 0

If your event uses the Field 1 camera for matches reported as field 0, set **Camera Output → Field ID 0 → Field 1 Camera** before enabling switching. Keep your normal raw IDs. The rule works throughout the event and follows your Field 1 HDMI input or Companion button. Field 2 is also available. Leave **Ignore** selected if your event does not use this convention. A direct assignment of raw ID 0 takes priority.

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
