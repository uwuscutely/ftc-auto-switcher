using System;
using System.Diagnostics;
using System.Threading;
using System.Runtime.InteropServices;

// One process owns one USB session. All stdout records are single lines.
[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class UsbSession : IBMDSwitcherCallback, IBMDSwitcherMixEffectBlockCallback
{
    private IBMDSwitcherMixEffectBlock block;

    public void Notify(uint change, uint mode)
    {
        if (change == AtemEvent.Disconnected)
        {
            Console.WriteLine("lost USB cable or switcher disconnected.");
            Environment.Exit(2);
        }
    }

    public void Notify(uint change)
    {
        if (change == AtemEvent.ProgramInputChanged)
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
            int input;
            if (!Int32.TryParse(line, out input) || input < 1 || input > 4)
                throw new InvalidOperationException("Invalid HDMI input.");
            block.SetProgramInput(input);
            // The SDK may return from SetProgramInput before its cached state updates.
            var confirmation = Stopwatch.StartNew();
            long actual = ProgramInput();
            while (actual != input && confirmation.ElapsedMilliseconds < 1500)
            {
                Thread.Sleep(25);
                actual = ProgramInput();
            }
            if (actual == input)
                Console.WriteLine("ack " + actual);
            else
            {
                Console.WriteLine("lost USB requested HDMI " + input +
                    " but the ATEM reports program input " + actual + ".");
                return;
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
