using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace PulseDeck.NetworkCheck;

internal static class MonitorRun
{
    internal static async Task<string> Run(int minutes, Action<View> show, CancellationToken cancel)
    {
        var folder = Capture.NewFolder();
        var report = new Report(DateTimeOffset.UtcNow, Capture.Timing);
        await Capture.Record(folder, TimeSpan.FromMinutes(minutes), sample =>
        {
            report.Samples.Add(sample);
            report.Reader.Poll(DateTimeOffset.MaxValue);
            show(report.Snapshot(DateTimeOffset.UtcNow));
        }, cancel);
        var end = DateTimeOffset.UtcNow;
        report.Reader.Poll(end);
        report.Write(folder, end);
        show(report.Snapshot(end));
        return folder;
    }

    // Complete a local network-only capture if the app exited before the final join.
    internal static int FinishLatest()
    {
        if (!Directory.Exists(Capture.Reports)) return 2;
        var folder = new DirectoryInfo(Capture.Reports).EnumerateDirectories("check-*")
            .Where(f => (f.Attributes & FileAttributes.ReparsePoint) == 0)
            .OrderByDescending(f => f.Name).FirstOrDefault()?.FullName;
        if (folder == null || File.Exists(Path.Combine(folder, "summary.txt")) ||
            File.Exists(Path.Combine(folder, "device-requests.csv"))) return 3;
        var file = Path.Combine(folder, "network.csv");
        if (!File.Exists(file) || (File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) return 4;
        Report? report = null;
        foreach (var line in File.ReadLines(file).Skip(1))
        {
            var a = line.Split(',');
            if (a.Length != 8 || !DateTimeOffset.TryParseExact(a[0], "O", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time)) continue;
            Reading Link(int i) => int.TryParse(a[i], out int ms) && ms >= 0 ? Reading.Ok(ms) : Reading.Missing("unavailable");
            report ??= new Report(time, Capture.Timing);
            report.Samples.Add(new Sample(time, Link(1), Link(3), Link(5), int.TryParse(a[7], out int dns) ? dns : null));
        }
        if (report == null) return 5;
        var end = report.Samples[^1].Time.AddSeconds(2);
        report.Reader.Poll(end);
        report.Write(folder, end);
        return 0;
    }
}
