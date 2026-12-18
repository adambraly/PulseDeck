using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace PulseDeck.NetworkCheck;

internal static class Capture
{
    internal static string Profile => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PulseDeck");
    internal static string Reports => Path.Combine(Profile, "NetworkChecks");
    internal static string Timing => Path.Combine(Profile, "Timing");

    internal static string NewFolder()
    {
        Directory.CreateDirectory(Reports);
        if ((File.GetAttributes(Reports) & FileAttributes.ReparsePoint) != 0) throw new IOException("Invalid reports folder");
        string path = Path.Combine(Reports, "check-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss-fff", CultureInfo.InvariantCulture));
        return Directory.CreateDirectory(path).FullName;
    }

    internal static async Task Record(string folder, TimeSpan duration, Action<Sample> receive, CancellationToken stop)
    {
        using var stream = new FileStream(Path.Combine(folder, "network.csv"), FileMode.CreateNew, FileAccess.Write, FileShare.Read);
        using var output = new StreamWriter(stream) { AutoFlush = true };
        output.WriteLine("utc,router_ms,router_result,internet_ms,internet_result,autoblow_ms,autoblow_result,autoblow_dns_ms");
        var timer = Stopwatch.StartNew();
        while (timer.Elapsed < duration && !stop.IsCancellationRequested)
        {
            var next = timer.Elapsed + TimeSpan.FromSeconds(2);
            try
            {
                var p = await Network.Take(stop);
                output.WriteLine(FormattableString.Invariant($"{p.Time:O},{p.Router.Ms},{p.Router.Status},{p.Internet.Ms},{p.Internet.Status},{p.Service.Ms},{p.Service.Status},{p.LookupMs}"));
                receive(p);
                var wait = (next > duration ? duration : next) - timer.Elapsed;
                if (wait > TimeSpan.Zero) await Task.Delay(wait, stop);
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { break; }
        }
    }
}
