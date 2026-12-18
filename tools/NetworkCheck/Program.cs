using System;
using System.Threading;
using System.Windows;

namespace PulseDeck.NetworkCheck;

internal static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
#if DIAGNOSTIC_TESTS
        if(args is ["--self-test"])return SelfTest.Run();
#endif
        // An open standalone dashboard must not prevent a run-scoped capture.
        if (args is ["--paired", var file])
        {
            try { return PairedCapture.Run(file).GetAwaiter().GetResult(); }
            catch (Exception) { return 1; }
        }
        using var mutex = new Mutex(true, @"Local\PulseDeck-NetworkCheck-v1", out bool own);
        if (!own) return 6;
        try
        {
            if (args is ["--finish-latest"]) return MonitorRun.FinishLatest();
            if (args is ["--capture"])
            {
                MonitorRun.Run(5, _ => { }, CancellationToken.None).GetAwaiter().GetResult();
                return 0;
            }
            if (args.Length > 0) return 2;
            return new Application().Run(new Dashboard());
        }
        catch (Exception)
        {
            if (args.Length == 0) MessageBox.Show("Could not start Network Check. PulseDeck is unaffected.", "Network Check");
            return 1;
        }
    }
}
