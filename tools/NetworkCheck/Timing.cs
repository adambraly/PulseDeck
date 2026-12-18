using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PulseDeck.NetworkCheck;

internal sealed record DeviceReply(DateTimeOffset Start, DateTimeOffset End, int Run, string Mode, string Model,
    string Operation, int Id, string Attempt, int? Check, int? Duration, string Outcome, int? Http);
internal sealed record ClockCheck(int Run, int Id, string Result, int? Lead, int? Recovery);

// Read only the numeric timing fields and known labels. Files can grow, be
// rotated by PulseDeck, or end in a partial line while a session is running.
internal sealed class TimingReader(string directory, DateTimeOffset from, string? onlyFile = null)
{
    internal readonly List<DeviceReply> Replies = [];
    internal readonly Dictionary<int, (DateTimeOffset Time, string Reason)> Stops = [];
    internal readonly Dictionary<(int, int), ClockCheck> Checks = [];
    private readonly Dictionary<string, Cursor> files = new(StringComparer.OrdinalIgnoreCase);
    internal bool ReadError { get; private set; }

    private sealed record Request(DateTimeOffset Start, string Model, string Operation, string Attempt, int? Check);
    private sealed class Cursor(int number)
    {
        internal readonly int Number = number;
        internal long Offset;
        internal DateTimeOffset? Origin;
        internal string Mode = "";
        internal bool Ignore;
        internal readonly Dictionary<int, Request> Requests = [];
        internal readonly StringBuilder Line = new();
    }

    private static string Field(JsonElement e, string key) =>
        e.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() ?? "" : "";
    private static int? Number(JsonElement e, string key) =>
        e.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out int n) ? n : null;

    internal void Poll(DateTimeOffset until)
    {
        if (!Directory.Exists(directory)) return;
        try
        {
            if ((File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0) { ReadError = true; return; }
            foreach (var file in new DirectoryInfo(directory).EnumerateFiles("paired-*.jsonl").OrderBy(f => f.Name))
            {
                if (onlyFile != null && file.Name != onlyFile) continue;
                if (!Regex.IsMatch(file.Name, @"^paired-\d{17}-[0-9a-f-]{36}\.jsonl$") ||
                    (file.Attributes & FileAttributes.ReparsePoint) != 0) continue;
                if (!files.TryGetValue(file.Name, out var cursor))
                    files[file.Name] = cursor = new Cursor(files.Count + 1);
                if (cursor.Ignore || file.Length <= cursor.Offset) continue;
                try
                {
                    using var stream = new FileStream(file.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                    stream.Position = cursor.Offset;
                    // PulseDeck's schema-1 logs use ASCII fields. Discard partial lines until LF.
                    for (int b; !cursor.Ignore && (b = stream.ReadByte()) != -1;)
                    {
                        cursor.Offset++;
                        if (b == '\n')
                        {
                            string line = cursor.Line.ToString();
                            cursor.Line.Clear();
                            try { Parse(cursor, line, until); }
                            catch (Exception ex) when (ex is JsonException or FormatException or ArgumentOutOfRangeException)
                            { ReadError = true; }
                        }
                        else if (cursor.Line.Length < 8192) cursor.Line.Append((char)b);
                    }
                }
                catch (FileNotFoundException) { /* rotated */ }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { ReadError = true; }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { ReadError = true; }
    }

    private void Parse(Cursor c, string line, DateTimeOffset until)
    {
        using var doc = JsonDocument.Parse(line);
        var row = doc.RootElement;
        if (row.ValueKind != JsonValueKind.Object) return;
        var kind = Field(row, "event");
        if (kind == "start")
        {
            string mode = Field(row, "mode");
            if (Number(row, "schema") != 1 || mode is not ("studio" or "manual" or "media") ||
               !DateTimeOffset.TryParse(Field(row, "startedUtc"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var origin))
            { c.Ignore = true; ReadError = true; return; }
            c.Origin = origin.ToUniversalTime(); c.Mode = mode;
            return;
        }
        if (kind == "end") { c.Ignore = true; return; }
        if (c.Origin == null || Number(row, "tMs") is not int t || t < 0) return;
        var time = c.Origin.Value.AddMilliseconds(t);
        if (time > until || time < from.AddMinutes(-2)) return;
        if (kind == "stopping" && time >= from)
        {
            var reason = Field(row, "reason") switch
            {
                "timing_uncertain" => "clock reading uncertain",
                "clock_gap" => "clock gap over limit",
                "clock_progress" => "unexpected clock progress",
                "deadline" => "clock check deadline missed",
                "heartbeat" => "heartbeat",
                "connection" => "connection",
                "device_button" => "device button",
                "shortcut" => "shortcut",
                "exit" => "app exit",
                "disconnect" => "disconnect",
                "valve" => "valve request",
                "rate_limit" => "rate limit",
                "device_state" => "device state",
                "ended" => "session ended",
                "start_failed" => "start failed",
                "manual_command" => "manual command",
                "pause" => "pause",
                "user_stop" => "user stop",
                _ => "other"
            };
            // A pause also requests a stop. Keep the final reason after a resume.
            Stops[c.Number] = (time, reason);
            return;
        }
        if (kind == "check" && time >= from && Number(row, "check") is int check)
        {
            var result = Field(row, "result") switch
            {
                "ok" => "ok",
                "recovered" => "recovered",
                "clock_gap" => "clock_gap",
                "timing_uncertain" => "timing_uncertain",
                "deadline" => "deadline",
                "clock_progress" => "clock_progress",
                _ => "other"
            };
            Checks[(c.Number, check)] = new(c.Number, check, result, Number(row, "ultraLeadMs"), Number(row, "recoveryMs"));
            return;
        }
        if (Number(row, "id") is not int id) return;
        if (kind == "request")
        {
            string model = Field(row, "model");
            if (model is not ("ultra" or "glide")) return;
            string op = Field(row, "operation") switch
            {
                "state" => "state",
                "target-speed" => "speed",
                "oscillate" => "oscillate",
                "target-speed/stop" or "oscillate/stop" or "sync-script/stop" => "stop",
                "sync-script/start" => "start",
                "sync-script/upload-funscript" => "upload",
                "sync-script/loop" => "loop",
                "sync-script/offset" => "offset",
                "valve/stroke-minus" or "valve/stroke-plus" => row.TryGetProperty("open", out var open) && open.ValueKind == JsonValueKind.True ? "valve-open" : "valve-close",
                _ => "other"
            };
            var attempt = Field(row, "attempt") switch { "first" => "first", "retry" => "retry", _ => "" };
            c.Requests[id] = new(time, model, op, attempt, Number(row, "check"));
        }
        else if ((kind is "reply" or "outstanding") && c.Requests.Remove(id, out var r) && time >= from && time >= r.Start)
        {
            var result = kind == "outstanding" ? "outstanding" : Field(row, "outcome") switch
            {
                "ok" => "ok",
                "timeout" => "timeout",
                "cancelled" => "cancelled",
                "network" => "network",
                "http" => "http",
                "invalid_json" => "invalid_json",
                _ => "other"
            };
            Replies.Add(new(r.Start, time, c.Number, c.Mode, r.Model, r.Operation, id, r.Attempt, r.Check,
                Number(row, "ms") ?? Number(row, "waitedMs"), result, Number(row, "status")));
        }
    }
}
