using System;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Runtime.InteropServices;

namespace Ftc
{
// One session per Electron utility process. SDK calls run on MTA pool threads.
// Callbacks only set flags, so no SDK or JavaScript re-entry is necessary.
[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class UsbSession : IBMDSwitcherCallback, IBMDSwitcherMixEffectBlockCallback
{
    private IBMDSwitcher device;
    private IBMDSwitcherMixEffectBlock block;
    private volatile bool disconnected;
    private int changed;

    public void Notify(uint change, uint mode)
    {
        if (change == AtemSdk.Disconnected) disconnected = true;
    }

    public void Notify(uint change)
    {
        if (change == AtemSdk.ProgramInputChanged) Interlocked.Exchange(ref changed, 1);
    }

    private void CheckConnected()
    {
        if (disconnected) throw new COMException("USB cable or switcher disconnected.");
    }

    public bool Disconnected { get { return disconnected; } }
    public bool HasChange { get { return Interlocked.Exchange(ref changed, 0) != 0; } }
    public bool MissingRuntime { get; private set; }

    public Task<string> Connect()
    {
        return Task.Run(() => {
            try
            {
                OpenDevice();
                return ProgramInput().ToString();
            }
            catch (Exception e)
            {
                if (e.HResult != unchecked((int)0x80040154)) throw;
                MissingRuntime = true;
                return "Install Blackmagic ATEM Switchers 11.0.1 software on this PC, then select Save & Connect.";
            }
        });
    }

    public Task<long> ReadProgram()
    {
        return Task.Run(() => ProgramInput());
    }

    public Task<string> Switch(int input, bool auto)
    {
        return Task.Run(() => {
            CheckConnected();
            if (input < 1 || input > 4) throw new ArgumentOutOfRangeException("input");
            try { SwitchInput(input, auto); }
            catch (InvalidOperationException e) { return e.Message; }
            CheckConnected();
            return String.Empty;
        });
    }


    private long ProgramInput()
    {
        CheckConnected();
        long current;
        block.GetProgramInput(out current);
        return current;
    }

    private bool InTransition()
    {
        bool active;
        block.GetInTransition(out active);
        return active;
    }

    private long PreviewInput()
    {
        long input;
        block.GetPreviewInput(out input);
        return input;
    }

    private void VerifyAutoReady()
    {
        if (InTransition())
            throw new InvalidOperationException("Wait for the current ATEM transition to finish.");

        bool previewTransition;
        block.GetPreviewTransition(out previewTransition);
        if (previewTransition)
            throw new InvalidOperationException("Turn off Preview Transition on the ATEM before using ATEM Auto.");

        var parameters = (IBMDSwitcherTransitionParameters)block;
        uint selection;
        parameters.GetNextTransitionSelection(out selection);
        if ((selection & AtemSdk.Background) == 0)
            throw new InvalidOperationException("Select BKGD under Next Transition on the ATEM before using ATEM Auto.");
    }

    private bool WaitFor(Func<bool> condition, int timeoutMs)
    {
        var time = Stopwatch.StartNew();
        while (!condition())
        {
            if (time.ElapsedMilliseconds >= timeoutMs) return false;
            CheckConnected();
            Thread.Sleep(25);
        }
        return true;
    }

    private void SwitchInput(int input, bool auto)
    {
        if (auto)
        {
            if (InTransition())
                throw new InvalidOperationException("Wait for the current ATEM transition to finish.");
            if (ProgramInput() == input) return;
            VerifyAutoReady();
            block.SetPreviewInput(input);
            if (!WaitFor(() => PreviewInput() == input, 1500))
                throw new InvalidOperationException("The ATEM did not confirm the requested preview input.");

            VerifyAutoReady();
            if (PreviewInput() != input)
                throw new InvalidOperationException("The ATEM preview input changed before AUTO.");
            if (ProgramInput() == input) return;
            CheckConnected();
            block.PerformAutoTransition();
        }
        else
        {
            block.SetProgramInput(input);
        }

        // The SDK may return before the cached switcher state catches up.
        if (!WaitFor(() => (!auto || !InTransition()) && ProgramInput() == input, auto ? 12000 : 1500))
            throw new InvalidOperationException("USB requested HDMI " + input +
                " but the ATEM reports program input " + ProgramInput() + ".");
    }

    private void OpenDevice()
    {
        var discovery = (IBMDSwitcherDiscovery)new CBMDSwitcherDiscovery();
        uint reason = 0;
        try { discovery.ConnectTo(String.Empty, out device, out reason); }
        catch (COMException)
        {
            throw new COMException("USB connection failed (" + reason.ToString("X8") + "). Check the cable and ATEM Software Control.");
        }
        Guid iid = typeof(IBMDSwitcherMixEffectBlockIterator).GUID;
        IntPtr pointer;
        device.CreateIterator(ref iid, out pointer);
        if (pointer == IntPtr.Zero) throw new InvalidOperationException("No mix/effects iterator.");
        IBMDSwitcherMixEffectBlockIterator iterator;
        try { iterator = (IBMDSwitcherMixEffectBlockIterator)Marshal.GetObjectForIUnknown(pointer); }
        finally { Marshal.Release(pointer); }
        iterator.Next(out block);
        if (block == null) throw new InvalidOperationException("No mix/effects block.");
        device.AddCallback(this);
        block.AddCallback(this);
    }
}
}
