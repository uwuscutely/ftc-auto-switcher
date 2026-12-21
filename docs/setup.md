# Operator Setup

## Install and Configure

Quit the older app from the tray. Extract the entire Windows x64 ZIP into a new writable local folder. Open **FTC Auto Switcher.exe** from that folder and keep the extracted files together. The ZIP is unsigned. Only use an approved release on managed computers.

The app stores settings, replay history and logs in **FTC-AutoSwitcher-Integrated-data** beside the EXE. Before the first launch, copy **FTC-AutoSwitcher-Integrated-data** from your 1.5 installation to the new folder. From older releases, copy **FTC-AutoSwitcher-data** and rename the copy **FTC-AutoSwitcher-Integrated-data**. Closing the window hides it in the tray. Select **Quit** there to exit. Each launch starts with automatic switching off.

1. Connect the OBS PC's Ethernet to the scoring LAN, and keep Wi-Fi for internet. Enter the FTC Live scoring address, including its port if required, for example `http://10.0.0.10`. Use **Find Events** and select a code, or enter the code manually. Nothing is installed on the scoring PC. Event discovery runs only when you request it.
2. Choose **Monitor Only**, select **Save & Connect**, and coordinate a practice start on each physical field. In Activity, match each physical field to the raw `payload.field` in its `MATCH_START` message. The displayed defaults of 1 and 2 are placeholders. Enter the observed IDs and confirm the verification checkbox. Check that timestamps are consistent with the OBS PC and that the app doesn't report stale or clock mismatch on fresh starts. Sync both machines' clocks with the operators if needed. Rehearse eliminations if you will automate them.
3. Choose one output mode. For **ATEM Ethernet**, connect the ATEM Mini to Ethernet, enter its IP, and choose HDMI 1–4 per field. The ATEM talks control over Ethernet (UDP 9910), while USB-C delivers program video to the ATEM video capture source in OBS. For **ATEM USB-C**, follow the USB setup below and map both HDMI inputs. For **Bitfocus Companion**, enable its HTTP API, set its admin URL (usually `http://127.0.0.1:8000` when on the OBS PC), and assign the two buttons in Companion to switch the intended cameras. Enter each page, row and column. Page starts at 1 and the normal grid starts at row 0 and column 0. A Companion response confirms receipt of the button press. Verify the downstream result in OBS.
4. Select **Save & Connect**. Use **Cut to Field 1** and **Cut to Field 2** before going live. These are real switches in each live output mode and turn automatic switching off. In Monitor mode the buttons simulate a switch. Check the selected camera in OBS. When both mappings work, select **Enable Switching** and rehearse fresh starts from both fields. Use **Disable Switching** before taking over on the ATEM panel or in Companion.
5. Disconnect and reconnect scoring during rehearsal. The app reconnects with backoff and keeps automatic switching off until you enable switching again. An output failure also turns switching off. Check the log and test manually before enabling switching again. The app sends no fallback command. A command already sent may take effect after switching is disabled or a timeout.

If scoring can't connect, check that the OBS PC can reach FTC Live over wired Ethernet and that the event code is from that scoring instance. If the Ethernet ATEM stays offline, check the ATEM's network settings and that its Ethernet address is reachable from the OBS PC. Avoid overlapping Ethernet and Wi-Fi subnets if Windows starts sending local traffic via the wrong interface.

## Finals and Field ID 0

Set this up during rehearsal. Under **Camera Output**, leave the two raw field IDs and outputs mapped as usual. Choose **Field 1 Camera** for **Field ID 0** if your scoring station reports finals as 0 and the event uses Field 1. This also works for a different HDMI number or a Companion button. Select **Field 2 Camera** if that is the physical field for those matches. **Ignore** leaves unassigned ID 0 without a camera. If a raw ID above already equals 0, its direct assignment is shown and this selector is disabled.

Recheck your field IDs and scoring clock, confirm verification, and select **Save & Connect**. Check the route in **Field Status** in Monitor Only, then test your output before enabling switching. The log preserves the incoming ID. The rule applies to every ID 0 match and remains saved until changed. A match reported as ID 2 still follows its normal mapping, regardless of playoff round. No switch depends on a name, match number or the length of a break.

## ATEM USB Setup

The USB library is part of the app archive. There is no separate USB executable or loose Ftc.Switcher.dll to unblock. If Windows still blocks a component, extract a fresh copy from the official release to a local folder and check with your IT administrator.

1. Install [ATEM Switchers 11.0.1 software](https://www.blackmagicdesign.com/support/family/atem-live-production-switchers) on the Windows OBS PC. Connect one powered ATEM Mini with a USB-C data cable. Keep the PC connected to the scoring LAN. Unplug the ATEM Ethernet cable for the rehearsal.
2. Verify that ATEM Software Control can switch inputs over USB. Close it and check the ATEM capture source in OBS.
3. Choose **ATEM USB-C**, map each field to its HDMI input and select **Save & Connect**. Wait for **ATEM Connected**. Try both manual cuts while watching OBS. Press a physical panel button and verify the displayed program input follows.
4. Enable switching for a practice match. Unplug USB and verify switching turns off. After reconnect, verify the picture and enable switching again.

The built-in USB library requires .NET Framework 4.7.2 or later and uses USB-only discovery and the first mix/effects block. It starts only when the operator connects USB mode. OBS captures video independently. Simultaneous control and video capture on the ATEM Mini Pro still require a hardware rehearsal. [Blackmagic SDK Manual, Switcher Discovery](https://documents.blackmagicdesign.com/DeveloperManuals/ATEMSDKManual.pdf?_v=1793775610000#page=62)

## ATEM Transition

Use **ATEM Transition** in ATEM USB-C or ATEM Ethernet mode. **Cut** switches the program input immediately. **ATEM Auto** sets the mapped camera on preview and runs AUTO using the switcher’s selected transition style and rate. Select MIX on the ATEM for a dissolve. Keep BKGD selected and Preview Transition off in ATEM Software Control. Save the setting with **Save & Connect**. It applies to manual switches, match starts and preparation cuts. Companion uses the actions on its own buttons.

## Field Status

The Field Status panel displays the most recent match update received for each field. An ID 0 assignment shares one card with its selected field, showing the latest reported ID. It shows the match name or number, API event type, time and scores when present in the message. Each card shows the saved camera route or Unmapped Field. In ATEM modes, it highlights the route when the switcher reports that HDMI input on program. Use the raw field IDs to verify the camera mapping. The panel clears when the scoring connection drops and fills again as updates arrive.

## Scoring Message Warnings

An “Ignored invalid JSON from FTC Live” line shows the message size and an escaped preview of up to 120 characters. A preview of "" indicates an empty text message. The plain-text heartbeat reply pong is ignored. Identical consecutive warnings are logged at most once per minute. These messages are dropped before match processing.

Field Status appears above the controls. Cards retain team numbers across updates for the same match and display scores and the winner when FTC Live supplies results. Since Start counts locally from FTC Live's start timestamp until an abort or result update. Manual cuts can be used for rehearsal or for operator overrides during an event. They turn automatic switching off until it is explicitly enabled again.

## Prepare the Next Match

While switching is enabled, a posted result or three minutes since the current tracked match started cues the next field if FTC Live has reported one unambiguous loaded match. An abort cancels the timer. A newer match start switches immediately and begins a fresh timer. If the load arrives later, the app can cue it then. Multiple loaded candidates leave the current picture up. A match starting still selects its own field. Manual cuts, disabling switching, and disconnecting clear pending preparation. Rehearse a start, load the next match on the other field, then post the first result and check for NEXT MATCH in the Activity Log.
