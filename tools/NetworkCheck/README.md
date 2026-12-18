# PulseDeck Network Check

This optional Windows utility compares network response times with the device replies already recorded by PulseDeck. It runs in a separate process and never connects to a device or changes playback.

![Example of the Network Check window with simulated measurements](../../docs/screenshots/network-check.png)

*Example with simulated data. Each chart uses its own vertical scale. Compare the numbers across rows.*

## Automatic checks in PulseDeck

[![PulseDeck settings with paired logs and automatic checks enabled in a test profile](../../docs/screenshots/network-preferences.png)](../../docs/screenshots/network-preferences.png)

Under **Settings → Playback & privacy**, enable **Paired timing logs** and **Automatic Network Check** while idle. The second switch defaults to off and requires the first. Turning off timing logs disables both. Existing reports remain available.

- A live paired start launches a hidden helper. This includes Manual Drive, Session Studio and Media Center. Idle, simulation and single-device sessions do not start it.
- Studio pauses and live video seeks keep the same check. Pausing a video ends the check, and resuming starts a new one. When the run ends, PulseDeck finishes writing the timing log and closes the helper’s input pipe. The helper reads only the matching timing file, then writes its report and exits. A short run can end before the first network measurement finishes.
- **Open network reports** in Settings, Manual Drive or Studio’s **Timing check** opens `%APPDATA%\PulseDeck\NetworkChecks\Paired`. The folder name matches the log without its `.jsonl` suffix. Newest names sort last. Reports rotate with the last five live paired runs. No device tokens or session contents are sent to the helper.
- Diagnostics are independent of the clock checks used for live playback. A helper failure leaves playback and both stop controls unchanged. See [issue #1](https://github.com/adambraly/PulseDeck/issues/1) for the latency investigation.

## Run a standalone check

1. Open **PulseDeck Network Check.exe**. PulseDeck can stay open. For a network-only check, PulseDeck can also be closed.
2. Select **5 min**, **10 min** or **15 min**, then **Start check**. You can minimize the window. **End check** saves a shorter report.
3. To include device timings, use **Settings → Playback & privacy → Paired timing logs** in PulseDeck before a live paired run. Manual Drive already requests device status at steady settings. Session Studio also reports script timing checks, retries and failures. Simulation alone provides no live device readings.
4. Choose **Open report** and read `summary.txt`. After reopening the utility, **Open reports** shows all saved checks.

## What the numbers mean

Every two seconds the utility measures three paths in parallel with a 1.8 second timeout.

| Row | Measurement |
| --- | --- |
| Router | ICMP echo to the Windows IPv4 gateway used for the internet check. A VPN, filtering or a router that ignores pings can leave this row blank. |
| Internet | TCP connection time to Cloudflare at `1.1.1.1` on port 443. |
| Autoblow | TCP connection time to `latency.autoblowapi.com` on port 443. The CSV records DNS lookup time separately. |
| AI Ultra and VacuGlide 2 | The duration of each status request in PulseDeck’s paired timing logs. The utility adds no device traffic. |

**Median** is the middle successful measurement. **P95** is the time within which 95% of successful measurements completed. **Missed** includes unsuccessful checks, timeouts and cancellations. The latest device value clears after eight seconds without a new reading. Each chart shows up to 50 recent successful measurements.

A **slow** status request took at least 500 ms or timed out. **Recovered** and **failed** count paired clock checks reported by Session Studio. Manual Drive and Media Center do not run the two-script clock check. Slow replies in those modes leave both counts unchanged.

For each slow request, compare the other device’s response when the two requests started within 20 ms. The utility also finds the closest network sample within 1.1 seconds of the request midpoint. Short disruptions can fall between samples. A delay affecting one device across many simultaneous requests helps narrow the investigation. It cannot establish which part of the path caused the delay.

The public checks only open and close TCP connections. They skip TLS, HTTP and authentication. The [Autoblow API reference](https://developers.autoblow.com/reference/http-api-v1-autoblow/) describes how device traffic is routed. A public connection cannot measure the time spent processing a device command or communicating with its assigned server. Status reply times do not measure physical movement.

## Local reports

Each standalone check creates a timestamped directory under `%APPDATA%\PulseDeck\NetworkChecks\`. It contains three files.

- `summary.txt` shows timing statistics, slow requests, overlapping valve activity and available stop categories. For a failed Studio clock check, it also lists the first and retry requests next to nearby network readings. Pending requests show elapsed waiting time.
- `network.csv` records the network measurements and their UTC timestamps.
- `device-requests.csv` matches logged requests to network readings. It includes operation categories, response times, retry and clock information when available. The offset is the network sample time minus the request midpoint, in milliseconds. Blank fields indicate missing information.

The utility reads supported timing files under `%APPDATA%\PulseDeck\Timing\` without changing them. It includes replies logged during the check, even if the run began earlier. It never reads device tokens. Reports contain private activity times. Standalone reports stay on this PC until you remove them. Automatic reports rotate with their timing logs. The public network endpoints receive connections from your network. No report data is uploaded.

## License

Network Check is covered by PulseDeck’s [PolyForm Noncommercial License 1.0.0](../../LICENSE). The publish command includes `LICENSE` and [third-party notices](../../THIRD_PARTY_NOTICES.md) beside the executable.

## Build on Windows

The Windows packaging script builds the utility automatically. You can also build the utility on its own. It requires the .NET 10 SDK to build and the x64 .NET 10 Desktop Runtime to run. From the repository root, run

```powershell
dotnet publish tools/NetworkCheck -c Release -o release/PulseDeck
```

Open `release\PulseDeck\PulseDeck Network Check.exe`. The optional `--capture` argument starts one five-minute check without a window. If an interruption leaves only a network CSV, `--finish-latest` can join the newest incomplete check with timing logs still available on this PC. It will leave an existing report intact.

### Offline verification

With PowerShell, build the test executable and run the local fixture checks. These use simulated measurements and write sample views to `test-output\`.

```powershell
dotnet publish tools/NetworkCheck -c Release -p:DiagnosticTests=true -o tools/NetworkCheck/test-dist
$test = Start-Process -FilePath '.\tools\NetworkCheck\test-dist\PulseDeck Network Check.exe' -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru
Get-Content .\test-output\check-result.txt
if ($test.ExitCode) { throw 'Network Check verification failed' }
```
