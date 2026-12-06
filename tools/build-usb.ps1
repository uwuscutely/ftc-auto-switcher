param([string]$Interop = $env:ATEM_INTEROP_DLL)
$ErrorActionPreference = 'Stop'
if (!$Interop -or !(Test-Path -LiteralPath $Interop)) {
    throw 'Set ATEM_INTEROP_DLL to the full path of the Windows SDK managed BMDSwitcherAPI interop assembly.'
}
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$outDir = Join-Path $PSScriptRoot '../native/bin'
New-Item -ItemType Directory -Force $outDir | Out-Null
$source = (Resolve-Path (Join-Path $PSScriptRoot '../native/UsbSession.cs')).Path
& $compiler /nologo /optimize+ /platform:x64 "/link:$Interop" "/out:$outDir/atem-usb.exe" $source
exit $LASTEXITCODE

