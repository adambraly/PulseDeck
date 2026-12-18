# What does the device report?

[Future local control design](local-control.md) · [Example Ultra exchange](examples/ultra-playback.json) · [Project home](../README.md)

**PulseDeck cloud connection · Reviewed 17 December 2026**

For an AI Ultra, the app can check which script is loaded, whether it is playing and how far its clock has advanced. The public response has no field for the measured physical position of the moving part. The VacuPump has a different interface and does return a pressure measurement.

[Paired Mode](paired-devices.md) maintains an independent connection and button stream for each device. It checks both states before issuing separate motor commands. In [paired Studio playback](paired-devices.md#live-session-studio), each device gets its own motion file. PulseDeck compares the two reported script times, verifies the loaded script identifiers and schedules valve commands locally. The timing diagram uses planned travel and does not read physical position or pressure.

## Start with a single seek

Suppose you move the video to **00:42**. Three numbers describe different things.

| Where the number comes from | Example | Meaning |
| --- | --- | --- |
| The source file | `{"at":42000,"pos":70}` | The author requested 70% travel at 42 seconds. |
| The request PulseDeck sends | `{"startTimeMs":42000}` | Play the already loaded script from 42 seconds. |
| The state returned by the service | `"syncScriptCurrentTime":42000` | The reported script clock reads 42 seconds. |

The third number cannot tell us whether the mechanism physically reached 70%. Even two matching clocks can accompany a mismatched video edit.

Here is a **simulated** reply to the seek, with a fictional script reference.

```json
{
  "operationalMode": "SYNC_SCRIPT_PLAYING",
  "motorTemperature": 31,
  "syncScriptToken": "SYNTHETIC-SCRIPT-A",
  "syncScriptCurrentTime": 42000,
  "syncScriptOffsetTime": 0,
  "syncScriptLoop": false
}
```

PulseDeck checks the mode, script reference and loop flag during a live seek. It reads the returned time but does not require an exact millisecond match before resuming video. The example uses a zero offset.

## From the PC to the device

```mermaid
sequenceDiagram
    participant P as PulseDeck on PC
    participant A as Autoblow cloud
    participant U as AI Ultra
    P->>A: Check connection and identify regional service
    A-->>P: Online status, model and region
    P->>A: Check firmware and current state
    P->>A: Upload timed positions
    Note over A: Convert and store the script
    U->>A: Download prepared script
    A-->>P: Loaded script reference and paused state
    P->>A: Start or seek with a timestamp
    A->>U: Relay command
    A-->>P: Report playing state
    P->>A: Pause playback
    P->>A: Read state again
    A-->>P: Report paused or idle state
```

This shows the logical flow. The PC talks to a regional service over HTTPS. An [Autoblow developer describes the device connection](https://forum.autoblow.com/t/local-ai-integration/216) as a persistent WebSocket to a regional server. The diagram omits the internal messages between that service and the firmware. The video stays on the PC.

### Follow the 13 requests

The [example JSON](examples/ultra-playback.json) uses the actual request builder from [PulseDeck's controller](../desktop/controller.ts) with a simulated service and a synthetic 90-second script. The request methods, paths, and decoded bodies came from the controller. All replies, timing values, HTTP statuses and identifiers are illustrative. There was no hardware session. The example excludes background events and periodic reads.

| Steps | What the app sends | What the reply establishes |
| --- | --- | --- |
| 1–3 | `GET /autoblow/connected`, then `info` and `state` on the selected regional service | Online status, matching model, firmware status and an acceptable starting mode. |
| 4–5 | Recheck state, then `PUT /autoblow/sync-script/upload-funscript` with one file part | A paused state and a new script reference. The [Ultra API](https://developers.autoblow.com/reference/http-api-v1-autoblow/) says the device downloads the script before the upload reply. |
| 6–8 | Disable looping, set the timing offset, read state | The same script is still paused and looping is off. PulseDeck does not independently compare the returned offset here. |
| 9 | `PUT /autoblow/sync-script/start` with `startTimeMs` equal to 0 | The expected script reports that it is playing. |
| 10–11 | Recheck the active script and send `start` again with 42000 | The seek reuses the loaded script. The sample has only one upload. |
| 12–13 | `PUT /autoblow/sync-script/stop` followed by `GET /autoblow/state` | A separate state check confirms an idle or paused mode. The loaded script can remain on the device. |

A later start may skip the upload when the prepared data, retained script reference and device state still match. The public API also accepts CSV. PulseDeck prepares its motion uploads as JSON in a file part called `file`. The `decodedJson` label in the example makes that file readable and is not a field sent to the server.

### What counts as confirmation?

| Evidence | What we can conclude | What remains unknown |
| --- | --- | --- |
| Successful HTTP response | The service returned success for the request. | Whether the expected device state has been reached. |
| Device state in a reply | The service reports a particular mode, target or script. | Whether the physical mechanism followed every cue. |
| A later state read | The reported mode or clock persisted or changed. | What happened between samples. |
| Sensor reading | A measured value was available for that sensor at that time. | Any physical quantity without its own measurement. |
| Timeout or lost connection | The app lacks confirmation. | Whether the last command took effect. Never assume a stop succeeded. |

Most [Ultra commands](https://developers.autoblow.com/reference/http-api-v1-autoblow/) return a state object. Other calls return connection details, firmware information or an acknowledgment. For example, the [VacuPump state update setting](https://developers.autoblow.com/reference/http-api-v1-vacupump/) can return `{"success":true}`. PulseDeck uses polling for pump readings. For a manual pressure command that returns incomplete state, the controller requests a fresh reading.

## Fields by device

| Model | Reported values | Interpretation |
| --- | --- | --- |
| [AI Ultra](https://developers.autoblow.com/reference/http-api-v1-autoblow/) | `oscillatorTargetSpeed`, `oscillatorLowPoint`, `oscillatorHighPoint`, `motorTemperature`, `syncScriptCurrentTime` | The first three are settings. Temperature is in °C. Time is in milliseconds. There is no documented live travel sensor field. |
| [VacuGlide 2](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) | `targetSpeed`, `strokePlusValve`, `strokeMinusValve`, `syncScriptCurrentTime` | Speed target, valve states and script time. These fields do not give absolute piston position. |
| [VacuPump](https://developers.autoblow.com/reference/http-api-v1-vacupump/) | `targetVacuumKpa`, `currentVacuumKpa`, `syncScriptPositionMs`, `syncScriptSectionIndex` | The requested and measured vacuum are separate values in signed kPa. The last two fields identify script time and the active exercise. |

**What the UI does with these fields.** [Controller.read](../desktop/controller.ts) maps the model-specific script time to the internal `Device.position` field. Despite the name, this value is a time. [Media Center](../src/useDeck.ts) drives its timeline from the video clock. The [session preview](../src/dashboard.tsx) calculates position from the plan. PulseDeck does not continuously correct drift from reported script times.

The controller normally requests state every 3.5 seconds for Ultra and VacuGlide 2 and every second for VacuPump. Requests can be delayed or skipped while another operation is pending. The [pressure display](../src/pressure.ts) expires readings after three seconds. On Ultra and VacuGlide 2 a separate server-sent event stream reports button presses. A button event is not a position sample.

## Where the binary file goes

The [Ultra script format and upload reference](https://developers.autoblow.com/reference/http-api-v1-autoblow/) describes the cloud converting timed positions into a device-specific binary and storing the script for nine days. A device token authorizes control. A script token identifies a stored script for reuse. Neither token describes the byte layout.

| Information | Available to PulseDeck? |
| --- | --- |
| Original timestamps and positions | Yes, from the selected source file. |
| Prepared upload contents | Yes, after [playback preparation](../src/sync.ts) and any chosen limits. |
| Loaded script identifier, playback state and time | Yes, from the service. |
| Converted Ultra bytes, byte layout, version and integrity rules | No documented return field or download operation in the public Ultra V1 API reviewed here. |
| Stored VacuPump exercises | A separate `GET /vacupump/sync-script/info/:token` operation returns structured exercise data, duration and count. PulseDeck does not call it. It gives no Ultra binary information. |

The device downloads the prepared file over a separate connection. PulseDeck can inspect its own requests and replies, which contain no copy of that file. The [local control proposal](local-control.md) lists ways a supported interface could avoid that dependency.

## What we could measure next

For a read-only timing report, record the video clock just before a state request and again when its reply arrives. At normal speed with zero offset, suppose the video moves from **42.00 s** to **42.20 s** while the device reports **42.10 s**. That reading fits inside the observation window. It does not prove a 100 ms delay. Repeated readings well outside the window could flag a timing issue, subject to server caching and clock semantics. Exclude pauses, seeks and buffering from a steady-playback comparison.

**Privacy.** Keep device and script tokens, event URLs, raw headers, hardware identifiers, private filenames and user scripts out of shared diagnostics. Use a session-local label such as `script A`, request and response times, requested timestamp, reported timestamp, offset, mode and error category. The [manufacturer's privacy policy](https://autoblow.com/privacy/) describes its role in relaying online commands.
