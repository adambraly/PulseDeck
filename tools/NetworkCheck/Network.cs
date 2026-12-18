using System;
using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;

namespace PulseDeck.NetworkCheck;

internal readonly record struct Reading(int? Ms, string Status)
{
    internal static Reading Missing(string reason) => new(null, reason);
    internal static Reading Ok(long ms) => new((int)ms, "ok");
}

internal sealed record Sample(DateTimeOffset Time, Reading Router, Reading Internet, Reading Service, int? LookupMs);

internal static class Network
{
    private const int TimeoutMs = 1800;
    internal const string Host = "latency.autoblowapi.com";
    private static readonly IPAddress Internet = IPAddress.Parse("1.1.1.1");

    // Get just the next hop Windows would use for the public reference.
    [StructLayout(LayoutKind.Explicit, Size = 56)]
    private struct Route { [FieldOffset(12)] public uint NextHop; }

    [DllImport("iphlpapi.dll")]
    private static extern int GetBestRoute(uint destination, uint source, out Route route);

    private static async Task<Reading> Gateway(CancellationToken token)
    {
        try
        {
            if (GetBestRoute(BitConverter.ToUInt32(Internet.GetAddressBytes()), 0, out var route) != 0 || route.NextHop == 0)
                return Reading.Missing("no_gateway");
            using var ping = new Ping();
            var response = await ping.SendPingAsync(new IPAddress((long)route.NextHop), TimeoutMs).WaitAsync(token);
            return response.Status == IPStatus.Success ? Reading.Ok(response.RoundtripTime) : Reading.Missing("no_echo");
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception e) when (e is PingException or SocketException or UnauthorizedAccessException or InvalidOperationException)
        { return Reading.Missing("no_echo"); }
    }

    // Connection setup only. No HTTP, TLS, cookies, credentials or application data.
    private static async Task<Reading> Connect(IPAddress peer, CancellationToken token)
    {
        try
        {
            using var client = new TcpClient(AddressFamily.InterNetwork);
            var timer = Stopwatch.StartNew();
            await client.ConnectAsync(peer, 443, token);
            return Reading.Ok(timer.ElapsedMilliseconds);
        }
        catch (SocketException e) { return Reading.Missing(e.SocketErrorCode == SocketError.ConnectionRefused ? "refused" : "unreachable"); }
    }

    private static async Task<(Reading Result, int? Lookup)> Service(CancellationToken token)
    {
        var timer = Stopwatch.StartNew();
        int? lookup = null;
        try
        {
            var address = await Dns.GetHostAddressesAsync(Host, AddressFamily.InterNetwork, token);
            lookup = (int)timer.ElapsedMilliseconds;
            if (address.Length == 0) return (Reading.Missing("dns_error"), lookup);
            return (await Connect(address[0], token), lookup);
        }
        catch (SocketException) { return (Reading.Missing("dns_error"), (int)timer.ElapsedMilliseconds); }
        catch (OperationCanceledException) { return (Reading.Missing(lookup.HasValue ? "timeout" : "dns_timeout"), lookup); }
    }

    private static async Task<Reading> Bounded(Task<Reading> task)
    {
        try { return await task; }
        catch (OperationCanceledException) { return Reading.Missing("timeout"); }
    }

    internal static async Task<Sample> Take(CancellationToken stop)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(stop);
        limit.CancelAfter(TimeoutMs);
        var time = DateTimeOffset.UtcNow;
        var gateway = Bounded(Gateway(limit.Token));
        var internet = Bounded(Connect(Internet, limit.Token));
        var service = Service(limit.Token);
        await Task.WhenAll(gateway, internet, service);
        stop.ThrowIfCancellationRequested();
        var api = await service;
        return new(time, await gateway, await internet, api.Result, api.Lookup);
    }
}
