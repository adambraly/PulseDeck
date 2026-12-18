using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace PulseDeck.NetworkCheck;

internal record Stats(string Label, int[] Values, int Missing, bool Stale = false)
{
    public int? Last => Values.Length == 0 || Stale ? null : Values[^1];
    public int? Percentile(double p) => Values.Length == 0 ? null : Values.Order().ElementAt((int)Math.Ceiling(Values.Length * p) - 1);
    public int? Median => Percentile(0.5);
    public int? Peak => Percentile(1);
    public int? P95 => Percentile(0.95);
    public static string Show(int? n) => n switch { null => "—", 0 => "<1", _ => n.Value.ToString(CultureInfo.InvariantCulture) };
    public override string ToString() => $"{Label,-18} {Values.Length,6} {Show(Median),8} {Show(P95),8} {Show(Peak),8} {Missing,10}";
}
internal sealed record View(Stats[] Stats, string Summary, string Source, int Samples, int Retries, int Stops, int Delays);

internal sealed class Report(DateTimeOffset from, string timingDirectory, string? onlyFile = null)
{
    internal readonly List<Sample> Samples = [];
    internal readonly TimingReader Reader = new(timingDirectory, from, onlyFile);

    internal Sample? Nearest(DeviceReply r)
    {
        if (Samples.Count == 0) return null;
        var middle = r.Start + (r.End - r.Start) / 2;
        var lo = 0; var hi = Samples.Count - 1;
        while (lo < hi)
        {
            int mid = (lo + hi) / 2;
            if (Samples[mid].Time < middle) lo = mid + 1;
            else hi = mid;
        }
        if (lo > 0 && (Samples[lo].Time - middle).Duration() > (Samples[lo - 1].Time - middle).Duration()) lo--;
        var s = Samples[lo];
        return Math.Abs((s.Time - middle).TotalMilliseconds) <= 1100 ? s : null;
    }

    internal static bool IsDelay(DeviceReply r) => r.Operation == "state" &&
        (r.Outcome == "timeout" || (r.Outcome == "ok" && r.Duration >= 500));

    internal View Snapshot(DateTimeOffset now)
    {
        Stats Link(string label, Func<Sample, Reading> select)
        {
            var data = Samples.Select(select).ToArray();
            var ok = data.Where(s => s.Ms.HasValue).Select(s => s.Ms!.Value).ToArray();
            return new(label, ok, data.Length - ok.Length, data.LastOrDefault().Ms == null);
        }
        Stats Device(string model, string name)
        {
            var rows = Reader.Replies.Where(r => r.Model == model && r.Operation == "state").OrderBy(r => r.End).ToArray();
            var ok = rows.Where(r => r.Outcome == "ok" && r.Duration.HasValue).Select(r => r.Duration!.Value).ToArray();
            return new(name, ok, rows.Length - ok.Length, rows.Length == 0 || rows[^1].Outcome != "ok" || (now - rows[^1].End).TotalSeconds > 8);
        }
        Stats[] lines = [Link("Router",x=>x.Router),Link("Internet",x=>x.Internet),Link("Autoblow",x=>x.Service),
                       Device("ultra","AI Ultra"),Device("glide","VacuGlide 2")];
        var latest = Reader.Replies.MaxBy(r => r.End);
        string source = latest == null ? "Waiting for paired activity" :
            (latest.Mode switch { "studio" => "Session Studio", "media" => "Media Center", _ => "Manual Drive" }) + ((now - latest.End).TotalSeconds > 8 ? " · last seen" : " · receiving");
        var slow = Reader.Replies.Where(IsDelay).ToArray();
        var paired = slow.Select(Nearest).OfType<Sample>().Where(s => s.Internet.Ms.HasValue && s.Service.Ms.HasValue).ToArray();
        int fast = paired.Count(s => s.Internet.Ms < 100 && s.Service.Ms < 100);
        int ultraSlow = slow.Count(r => r.Model == "ultra");
        var checks = Reader.Checks.Values;
        var summary = slow.Length == 0 ?
            (lines[3].Values.Length + lines[4].Values.Length == 0 ? "Network checks work independently. Paired device data appears during a logged live run." :
            "Successful status replies took under 500 ms. No device status timeouts observed.") :
            paired.Length == 0 ? "Slow device checks observed. No nearby pair of successful public measurements yet." :
            $"Both public connections took under 100 ms near {fast} of {paired.Length} matched slow device checks.";
        if (slow.Length > 0) summary = $"Slow status checks · Ultra {ultraSlow}   /   Glide {slow.Length - ultraSlow}.   " + summary;
        if (Reader.ReadError) summary = "Some timing rows could not be read. Device results may be incomplete.";
        return new(lines, summary, source, Samples.Count, checks.Count(v => v.Result == "recovered"),
            checks.Count(v => v.Result is not ("ok" or "recovered")), slow.Length);
    }

    internal void Write(string folder, DateTimeOffset until)
    {
        var rows = Reader.Replies.OrderBy(r => r.Start).ToArray();
        var stats = Snapshot(until);
        static StreamWriter CreateReport(string path) => new(new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.Read));
        using (var csv = CreateReport(Path.Combine(folder, "device-requests.csv")))
        {
            csv.WriteLine("request_utc,reply_utc,run,mode,device,operation,id,attempt,status,ms_or_waited,http,check_id,check_result,ultra_lead_ms,check_elapsed_ms,nearby_utc,offset_ms,router_ms,internet_ms,autoblow_ms,dns_ms");
            foreach (var r in rows)
            {
                var net = Nearest(r);
                int? offset = net == null ? null : (int)Math.Round((net.Time - (r.Start + (r.End - r.Start) / 2)).TotalMilliseconds);
                var c = r.Check is int id ? Reader.Checks.GetValueOrDefault((r.Run, id)) : null;
                csv.WriteLine(FormattableString.Invariant($"{r.Start:O},{r.End:O},{r.Run},{r.Mode},{r.Model},{r.Operation},{r.Id},{r.Attempt},{r.Outcome},{r.Duration},{r.Http},{r.Check},{c?.Result},{c?.Lead},{c?.Recovery},{net?.Time:O},{offset},{net?.Router.Ms},{net?.Internet.Ms},{net?.Service.Ms},{net?.LookupMs}"));
            }
        }
        using var result = CreateReport(Path.Combine(folder, "summary.txt"));
        result.WriteLine("PulseDeck Network Check   /   Local report");
        result.WriteLine($"{from:yyyy-MM-dd HH:mm:ss} to {until:yyyy-MM-dd HH:mm:ss} UTC");
        result.WriteLine();
        result.WriteLine("Times in milliseconds. P95 is the 95th percentile of successful readings.");
        result.WriteLine("Target                 OK   Median      P95     Peak    Missing");
        foreach (var row in stats.Stats) result.WriteLine(row);
        result.WriteLine();
        if (Samples.Count == 0) result.WriteLine("Run ended before a network sample completed.");
        result.WriteLine(stats.Summary);
        result.WriteLine($"Slow or timed out status requests · {stats.Delays}     Recovered checks · {stats.Retries}     Failed checks · {stats.Stops}");
        if (rows.Length == 0) result.WriteLine("No paired requests matched this window. The network measurements are still available.");
        foreach (var group in rows.GroupBy(r => (r.Run, r.Mode)))
        {
            var slow = group.Where(IsDelay).ToArray();
            int nearValve = slow.Count(r => group.Any(v => v.Operation.StartsWith("valve-", StringComparison.Ordinal) && v.Start <= r.End && v.End >= r.Start));
            result.WriteLine($"Run {group.Key.Run} ({group.Key.Mode}) · {group.Count()} requests · {slow.Length} slow status checks · {nearValve} overlapped a valve request.");
        }
        result.WriteLine();
        foreach (var (run, stop) in Reader.Stops)
            result.WriteLine($"Run {run} · PulseDeck requested a stop at {stop.Time:HH:mm:ss.fff} UTC · {stop.Reason}.");
        if (stats.Stops > 0)
        {
            result.WriteLine();
            result.WriteLine("Failed Studio clock checks (UTC). A pending request shows time waited, not a response time.");
            result.WriteLine("Time          Attempt  Device    Outcome         ms     Router    Internet  Autoblow");
            foreach (var r in rows)
            {
                if (r.Check is not int id || !Reader.Checks.TryGetValue((r.Run, id), out var check)
                    || check.Result is "ok" or "recovered") continue;
                var p = Nearest(r);
                string outcome = r.Outcome == "outstanding" ? "pending" : r.Outcome;
                result.WriteLine($"{r.Start:HH:mm:ss.fff}  {r.Attempt,-9}{r.Model,-10}{outcome,-16}{Stats.Show(r.Duration),-7}{Stats.Show(p?.Router.Ms),-10}{Stats.Show(p?.Internet.Ms),-10}{Stats.Show(p?.Service.Ms)}");
            }
            result.WriteLine();
        }
        if (stats.Delays > 0)
        {
            result.WriteLine("Slow status checks (UTC). Peer shows a successful status reply for the other device when requests began within 20 ms.");
            result.WriteLine("Time          Device    Elapsed   Peer      Router    Internet  Autoblow  Offset");
            foreach (var r in rows.Where(IsDelay))
            {
                var p = Nearest(r);
                var peer = rows.FirstOrDefault(x => x.Run == r.Run && x.Operation == "state" && x.Model != r.Model && x.Outcome == "ok" && x.Attempt == r.Attempt && Math.Abs((x.Start - r.Start).TotalMilliseconds) <= 20);
                var midpoint = r.Start + (r.End - r.Start) / 2;
                string offset = p == null ? "—" : Math.Round((p.Time - midpoint).TotalMilliseconds).ToString(CultureInfo.InvariantCulture);
                result.WriteLine($"{r.Start:HH:mm:ss.fff}  {r.Model,-10}{Stats.Show(r.Duration),-10}{Stats.Show(peer?.Duration),-10}{Stats.Show(p?.Router.Ms),-10}{Stats.Show(p?.Internet.Ms),-10}{Stats.Show(p?.Service.Ms),-10}{offset}");
            }
            result.WriteLine();
        }
        result.WriteLine("Router uses ICMP echo to the Windows IPv4 next hop. A missing echo can mean filtering.");
        result.WriteLine("Internet and Autoblow use TCP 443 to 1.1.1.1 and latency.autoblowapi.com. DNS is separate.");
        result.WriteLine("Device rows use status requests from PulseDeck. Missing includes cancellations and unsuccessful replies.");
        result.WriteLine("A slow status check means at least 500 ms or a timeout. Upload and start times are in device-requests.csv.");
        result.WriteLine("Network samples are matched to request midpoints within 1.1 seconds. A brief spike can be missed.");
        result.WriteLine("The public endpoint may differ from the connected device's cluster. These comparisons cannot isolate the cause.");
    }
}
