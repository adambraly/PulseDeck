using System;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace PulseDeck.NetworkCheck;

// Each live paired run gets one file and one child process. Only the handle
// inherited from PulseDeck controls the lifetime. No device API is used.
internal static class PairedCapture
{
    private static void RequireRegular(string path, bool directory)
    {
        var attrs = File.GetAttributes(path);
        if ((attrs & FileAttributes.ReparsePoint) != 0 || ((attrs & FileAttributes.Directory) != 0) != directory)
            throw new IOException("Invalid paired reporting path.");
    }

    internal static async Task<int> Run(string file)
    {
        var profile = Environment.GetEnvironmentVariable("PULSEDECK_NETWORK_PROFILE");
        if (string.IsNullOrWhiteSpace(profile) || !Path.IsPathFullyQualified(profile) ||
            !Regex.IsMatch(file, @"\Apaired-\d{17}-[a-f0-9-]{36}\.jsonl\z") ||
            !DateTimeOffset.TryParseExact(file.Substring(7, 17), "yyyyMMddHHmmssfff",
                CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var start))
            return 2;

        var timing = Path.Combine(profile, "Timing");
        RequireRegular(timing, true);
        RequireRegular(Path.Combine(timing, file), false);
        RequireRegular(Path.Combine(profile, "paired-timing.enabled"), false);
        RequireRegular(Path.Combine(profile, "paired-network.enabled"), false);
        var root = Path.Combine(profile, "NetworkChecks");
        var paired = Path.Combine(root, "Paired");
        foreach (var path in new[] { root, paired })
        {
            Directory.CreateDirectory(path);
            RequireRegular(path, true);
        }
        var folder = Path.Combine(paired, Path.GetFileNameWithoutExtension(file));
        if (Directory.Exists(folder)) return 3;
        Directory.CreateDirectory(folder);
        RequireRegular(folder, true);
        var report = new Report(start, timing, file);
        using var input = Console.OpenStandardInput();
        using var output = Console.OpenStandardOutput();
        using var stop = new CancellationTokenSource();

        // Windows pipe reads can block synchronously. Keep them off the sampling thread.
        var listen = Task.Run(() => {
            try { input.ReadByte(); }
            catch (IOException) { /* Parent closed its handle. */ }
            finally { stop.Cancel(); }
        });
        output.WriteByte(1);
        output.Flush();
        await Capture.Record(folder, TimeSpan.MaxValue, report.Samples.Add, stop.Token);
        await listen;
        // PulseDeck closes the pipe after the last timing row has been flushed.
        // Read this run alone, including any replies from before helper startup.
        var end = DateTimeOffset.UtcNow;
        report.Reader.Poll(DateTimeOffset.MaxValue);
        report.Write(folder, end);
        return report.Reader.ReadError ? 4 : 0;
    }
}
