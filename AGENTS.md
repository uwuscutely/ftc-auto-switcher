# FTC Auto Switcher

- Run on the Windows OBS PC. Keep scoring discovery on demand and consume the FTC Live WebSocket for match starts and post-result camera preparation. Verify schema changes against the versioned API excerpt in docs.
- Keep Monitor Only, ATEM Ethernet, ATEM USB and Bitfocus Companion mutually exclusive. Opening or reconnecting an output must never cut a camera. Use an empty address with Blackmagic SDK discovery for USB.
- Begin with switching disabled. Require explicit enable after reconnect, manual cuts or output failure. Persist the replay guard before dispatch. Never replay ambiguous commands.
- Keep Windows SDK activation and device calls outside the Electron main and renderer processes. Load output drivers only when the operator connects. Keep activity updates bounded and respect reduced motion.
- Use Title Case for controls, sentence case for instructions and conventional casing for FTC, ATEM, HDMI, OBS and USB. Report observed connection states and provide an actionable recovery when setup fails.
- Use npm test and the packaged desktop smoke test. Report separately what ran against mocks, a packaged executable and physical hardware. Keep local configuration, device logs, dependencies, vendor SDK files and release binaries out of Git.

## Dependency Sources and Release Review

- Obtain vendor SDKs, generated bindings and protocol contracts from the vendor or the equipment operator's versioned export. Generate USB interfaces from the official Blackmagic IDL. Reject SDK binaries copied from sample apps, forks, mirrors or abandoned repositories.
- For each direct dependency or copied asset, record its purpose, publisher, locked version, license and upstream link in DEPENDENCIES.md. For community-maintained integrations, identify the maintainer explicitly and check recent releases, archived status, supported runtime and advisories before adoption or upgrades.
- Before a release, compare locked versions with the publisher's stable releases. Run npm outdated, npm audit and npm audit --omit=dev. Investigate build-time advisories too. Document outstanding findings and compatibility constraints. Review lockfile sources and integrity hashes. Exercise both packaged formats on Windows after Electron or packaging changes.

## GitHub Releases

- Publish a GitHub Release for every version change. Verify that package.json, package-lock.json and the displayed app version agree, then run the automated tests and smoke-test both Windows packages.
- Tag the tested commit as v followed by the package version. Publish release notes with the changes, verification and known limitations. Attach the fast-start Windows x64 ZIP and single-file portable EXE from that build. GitHub generates the source archives from the tag.
- Verify the published release points to the tested commit and lists both assets. Keep the Blackmagic SDK and local build files outside the release.
