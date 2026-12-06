param([Parameter(Mandatory)][string]$Idl, [Parameter(Mandatory)][string]$Output)
$ErrorActionPreference = 'Stop'
$definition = [IO.File]::ReadAllText((Resolve-Path -LiteralPath $Idl).Path)

# Validate the 11.0.1 interfaces and signatures before generating COM declarations.
# Each unused method before a used one still occupies one vtable slot.
function Write-Interface($name, $iid, $methods) {
    $header = 'uuid\(' + $iid + '\)[^\]]*\]\s*interface ' + $name + '\s*:\s*IUnknown\s*\{([^}]+)\}'
    $body = [regex]::Match($definition, $header, 'IgnoreCase')
    if (!$body.Success) { throw "Expected ATEM 11.0.1 interface $name ($iid)." }
    "[ComImport, Guid(`"$iid`"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]"
    "public interface $name"
    '{'
    $remaining = $methods.Count
    $slot = 0
    foreach ($entry in [regex]::Matches($body.Groups[1].Value, 'HRESULT\s+(\w+)\s*\(([^;]*)\);')) {
        $method = $entry.Groups[1].Value
        if ($methods.Contains($method)) {
            $signature = $methods[$method]
            if (($entry.Groups[2].Value -replace '\s+', '') -cne ($signature[0] -replace '\s+', '')) {
                throw "Unexpected ATEM SDK signature for $name.$method."
            }
            '    ' + $signature[1]
            if (--$remaining -eq 0) { break }
        } else {
            "    void UnusedSlot$slot();"
        }
        $slot++
    }
    if ($remaining) { throw "Missing ATEM SDK methods on $name." }
    '}'
    ''
}

if ($definition -notmatch 'typedef long long BMDSwitcherInputId;' -or
    $definition -notmatch 'uuid\(A9CDC765-3787-409D-A1E5-29F4F034A599\)[^\]]*\]\s*coclass CBMDSwitcherDiscovery') {
    throw 'Expected ATEM 11.0.1 discovery class and 64-bit input IDs.'
}

$source = @(
    '// Generated from the Blackmagic ATEM Switchers SDK 11.0.1 Windows IDL.'
    'using System;'
    'using System.Runtime.InteropServices;'
    ''
    '[ComImport, Guid("A9CDC765-3787-409D-A1E5-29F4F034A599"), ClassInterface(ClassInterfaceType.None)]'
    'public class CBMDSwitcherDiscovery {}'
    ''
    Write-Interface 'IBMDSwitcherDiscovery' '28449053-AC7A-49EB-ACD2-D1E0C57DC627' ([ordered]@{
        ConnectTo = '[in] BSTR deviceAddress, [out] IBMDSwitcher** switcherDevice, [out] BMDSwitcherConnectToFailure* failReason',
                    'void ConnectTo([MarshalAs(UnmanagedType.BStr)] string address, out IBMDSwitcher device, out uint reason);'
    })
    Write-Interface 'IBMDSwitcher' '01F7477F-8F75-4812-9288-697DC41143A3' ([ordered]@{
        CreateIterator = '[in] REFIID iid, [out] LPVOID* ppv', 'void CreateIterator([In] ref Guid iid, out IntPtr iterator);'
        AddCallback = '[in] IBMDSwitcherCallback* callback', 'void AddCallback(IBMDSwitcherCallback callback);'
    })
    Write-Interface 'IBMDSwitcherMixEffectBlockIterator' '09AEA418-EADF-4C89-AA1E-AEE39FB51CC7' ([ordered]@{
        Next = '[out] IBMDSwitcherMixEffectBlock** mixEffectBlock', 'void Next(out IBMDSwitcherMixEffectBlock block);'
    })
    Write-Interface 'IBMDSwitcherMixEffectBlock' 'E7DDAB9C-610F-4EFB-AA7C-E35D2C48B730' ([ordered]@{
        GetProgramInput = '[out] BMDSwitcherInputId* value', 'void GetProgramInput(out long input);'
        SetProgramInput = '[in] BMDSwitcherInputId value', 'void SetProgramInput(long input);'
        GetPreviewInput = '[out] BMDSwitcherInputId* value', 'void GetPreviewInput(out long input);'
        SetPreviewInput = '[in] BMDSwitcherInputId value', 'void SetPreviewInput(long input);'
        GetPreviewTransition = '[out] BOOL* value', 'void GetPreviewTransition([MarshalAs(UnmanagedType.Bool)] out bool enabled);'
        PerformAutoTransition = 'void', 'void PerformAutoTransition();'
        GetInTransition = '[out] BOOL* value', 'void GetInTransition([MarshalAs(UnmanagedType.Bool)] out bool active);'
        AddCallback = '[in] IBMDSwitcherMixEffectBlockCallback* callback', 'void AddCallback(IBMDSwitcherMixEffectBlockCallback callback);'
    })
    Write-Interface 'IBMDSwitcherTransitionParameters' '83755CE5-748B-4E49-A856-AC95B8CCD215' ([ordered]@{
        GetNextTransitionSelection = '[out] BMDSwitcherTransitionSelection* selection', 'void GetNextTransitionSelection(out uint selection);'
    })
    Write-Interface 'IBMDSwitcherCallback' 'EE50FC2C-D0D7-42D6-965A-57498CECC1F6' ([ordered]@{
        Notify = '[in] BMDSwitcherEventType eventType, [in] BMDSwitcherVideoMode coreVideoMode', 'void Notify(uint change, uint mode);'
    })
    Write-Interface 'IBMDSwitcherMixEffectBlockCallback' '5BC629A0-4271-4597-9E87-9B563F519238' ([ordered]@{
        Notify = '[in] BMDSwitcherMixEffectBlockEventType eventType', 'void Notify(uint change);'
    })
    'internal static class AtemSdk {'
    foreach ($event in ([ordered]@{
        Background = 'bmdSwitcherTransitionSelectionBackground'
        Disconnected = 'bmdSwitcherEventTypeDisconnected'
        ProgramInputChanged = 'bmdSwitcherMixEffectBlockEventTypeProgramInputChanged'
    }).GetEnumerator()) {
        $value = [regex]::Match($definition, '\b' + $event.Value + '\s*=\s*(?:/\*[^*]+\*/\s*)?(0x[0-9a-fA-F]+)')
        if (!$value.Success) { throw "Missing ATEM SDK event $($event.Value)." }
        "    internal const uint $($event.Key) = $($value.Groups[1].Value);"
    }
    '}'
)
[IO.File]::WriteAllLines($Output, [string[]]$source)
