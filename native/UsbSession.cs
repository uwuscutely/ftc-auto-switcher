using System;
using System.Diagnostics;
using System.Threading;
using System.Runtime.InteropServices;
using System.Reflection;

[assembly: AssemblyTitle("FTC Auto Switcher USB Helper")]
[assembly: AssemblyProduct("FTC Auto Switcher")]
[assembly: AssemblyDescription("Blackmagic ATEM USB control for FTC Auto Switcher")]

// One process owns one USB session. All stdout records are single lines.
[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class UsbSession : IBMDSwitcherCallback, IBMDSwitcherMixEffectBlockCallback
{
    private IBMDSwitcherMixEffectBlock block;

    public void Notify(uint change, uint mode)
    {
        if (change == AtemSdk.Disconnected)
        {
            Console.WriteLine("lost USB cable or switcher disconnected.");
            Environment.Exit(2);
        }
    }

    public void Notify(uint change)
    {
        if (change == AtemSdk.ProgramInputChanged)
        {
            try { Console.WriteLine("program " + ProgramInput()); }
            catch (COMException) { Console.WriteLine("lost Could not read the USB program input."); }
        }
    }

    private long ProgramInput()
    {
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

    private static bool WaitFor(Func<bool> condition, int timeoutMs)
    {
        var time = Stopwatch.StartNew();
        while (!condition())
        {
            if (time.ElapsedMilliseconds >= timeoutMs) return false;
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

    private void Run()
    {
        var discovery = (IBMDSwitcherDiscovery)new CBMDSwitcherDiscovery();
        IBMDSwitcher device;
        uint reason = 0;
        try { discovery.ConnectTo(String.Empty, out device, out reason); }
        catch (COMException)
        {
            Console.WriteLine("lost USB connection failed (" + reason.ToString("X8") + "). Check the cable and ATEM Software Control.");
            return;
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
        Console.WriteLine("ready " + ProgramInput());
        string line;
        while ((line = Console.ReadLine()) != null)
        {
            bool auto = line.StartsWith("auto ", StringComparison.Ordinal);
            int input;
            if (!Int32.TryParse(auto ? line.Substring(5) : line, out input) || input < 1 || input > 4)
                throw new InvalidOperationException("Invalid HDMI input.");
            try
            {
                SwitchInput(input, auto);
                Console.WriteLine("ack " + input);
            }
            catch (InvalidOperationException error)
            {
                Console.WriteLine("reject " + error.Message);
            }
        }
        GC.KeepAlive(device);
    }

    [MTAThread]
    public static int Main()
    {
        try { new UsbSession().Run(); return 0; }
        catch (Exception error)
        {
            if (error.HResult == unchecked((int)0x80040154))
                Console.WriteLine("fatal Install Blackmagic ATEM Switchers 11.0.1 software on this PC, then select Save & Connect.");
            else
                Console.WriteLine("lost ATEM SDK error: " + error.Message.Replace('\n', ' ').Replace('\r', ' '));
            return 1;
        }
    }
}
