# Dependency Inventory

Integrated variant reviewed December 20, 2026. The lockfile records the full npm dependency tree and integrity hashes. Use npm ci to reproduce it.

| Component | Version | Purpose and license | Publisher source |
| --- | --- | --- | --- |
| Electron | 45.6.1 | Windows desktop runtime, MIT | [Electron](https://github.com/electron/electron) |
| electron-builder | 26.18.0 | Windows packaging and portable launcher, MIT | [electron-builder](https://github.com/electron-userland/electron-builder) |
| ws | 8.23.1 | FTC scoring WebSocket, MIT | [ws](https://github.com/websockets/ws) |
| atem-connection | 3.11.1 | Ethernet ATEM driver, MIT, maintained by the Sofie Automation community | [Sofie Automation](https://github.com/Sofie-Automation/sofie-atem-connection) |
| Lucide Static | 1.88.0 | Four locally bundled icons, ISC with upstream Feather attribution in src/icons/LICENSE | [Lucide](https://github.com/lucide-icons/lucide) |
| node-api-dotnet | 0.9.47 | In-app .NET Framework bridge, MIT, public preview | [Microsoft](https://github.com/microsoft/node-api-dotnet) |
| Blackmagic ATEM Switchers SDK | 11.0.1 | USB COM interfaces generated from the vendor's Windows IDL, under the license in the IDL | [Blackmagic Design](https://www.blackmagicdesign.com/uk/developer/products/atem/sdk-and-software) |

The Windows USB library uses the installed .NET Framework compiler and runs with .NET Framework 4.7.2 or later. Node.js 24 and npm support development and testing. FTC Live 8.1.0 BIOBUZZ supplies the protocol contract in docs/openapi-spec.json. Companion uses the publisher's HTTP button API. [Microsoft .NET Framework](https://dotnet.microsoft.com/en-us/download/dotnet-framework) · [Node.js](https://nodejs.org/) · [Bitfocus](https://github.com/bitfocus/companion/blob/main/docs/user-guide/5_remote-control/http-remote-control.md)

The December 20 production audit reported zero findings. The full audit reported 12 moderate and one high in build tooling and its dependencies, including glob, minimatch, semver and tar. The high severity finding is in the tar package used by the build tools. Use trusted archives and review updates before a public release. npm outdated reported Electron 45.8.2 and ws 8.23.4 as newer. The variant preserves the baseline locks and adds only the Microsoft bridge. All 309 package resolutions use the npm registry and have SHA-512 integrity values.

The reviewed Windows BMDSwitcherAPI.idl file had SHA-256 23051F97050756B67AD6E54DBC70E692C3DB13B6BD892769AF4866EAA2371B1E. All npm lockfile package resolutions used registry.npmjs.org and included integrity hashes. The Sofie package registry metadata was updated November 20, 2026.
