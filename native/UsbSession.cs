using System;
using System.Runtime.InteropServices;
using BMDSwitcherAPI;

// One process owns one USB session. All stdout records are single lines.
[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class UsbSession : IBMDSwitcherCallback, IBMDSwitcherMixEffectBlockCallback
{
    private IBMDSwitcherMixEffectBlock block;

    public void Notify(_BMDSwitcherEventType change, _BMDSwitcherVideoMode mode)
    {
        if (change == _BMDSwitcherEventType.bmdSwitcherEventTypeDisconnected)
        {
            Console.WriteLine("lost USB cable or switcher disconnected.");
            Environment.Exit(2);
        }
    }

    public void Notify(_BMDSwitcherMixEffectBlockEventType change)
    {
        if (change == _BMDSwitcherMixEffectBlockEventType.bmdSwitcherMixEffectBlockEventTypeProgramInputChanged)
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
        _BMDSwitcherConnectToFailure reason = 0;
        try { discovery.ConnectTo(String.Empty, out device, out reason); }
        catch (COMException)
        {
            Console.WriteLine("lost USB connection failed (" + reason + "). Check the cable and ATEM Software Control.");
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
            Console.WriteLine("ack " + ProgramInput());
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
                Console.WriteLine("fatal Install Blackmagic ATEM Switchers software on this PC, then select Save & Connect.");
            else
                Console.WriteLine("lost ATEM SDK error: " + error.Message.Replace('\n', ' ').Replace('\r', ' '));
            return 1;
        }
    }
}
