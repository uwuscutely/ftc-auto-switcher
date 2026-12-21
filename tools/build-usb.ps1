param([string]$SdkIdl = $env:ATEM_SDK_IDL)
$ErrorActionPreference = 'Stop'
if (!$SdkIdl -or !(Test-Path -LiteralPath $SdkIdl -PathType Leaf)) {
    throw 'Set ATEM_SDK_IDL to Windows/include/BMDSwitcherAPI.idl from the Blackmagic ATEM Switchers SDK 11.0.1.'
}
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$outDir = (New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot '../native/bin')).FullName
$source = (Resolve-Path (Join-Path $PSScriptRoot '../native/UsbSession.cs')).Path
$interop = Join-Path $outDir 'AtemInterop.g.cs'
& (Join-Path $PSScriptRoot 'generate-atem-interop.ps1') -Idl $SdkIdl -Output $interop
& $compiler /target:library /nologo /optimize+ /platform:x64 "/out:$outDir\Ftc.Switcher.dll" $source $interop
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$sha = [Security.Cryptography.SHA256]::Create()
try {
    $bytes = [IO.File]::ReadAllBytes((Join-Path $outDir 'Ftc.Switcher.dll'))
    $hash = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '').ToLowerInvariant()
} finally { $sha.Dispose() }
[IO.File]::WriteAllText((Join-Path $outDir 'Ftc.Switcher.sha256'), $hash)
