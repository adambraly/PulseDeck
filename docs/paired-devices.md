# Paired Mode for AI Ultra and VacuGlide 2

[Back to PulseDeck](../README.md#paired-mode)

> [!WARNING]
> **Live paired playback is experimental.** PulseDeck compares script clocks. It cannot verify physical synchronization or measure suction in the paired chamber. One device may keep running after the other stops. Keep both power controls within reach. If either device behaves unexpectedly or you feel discomfort, stop both devices using their physical controls and release any vacuum immediately. Review the [safety disclaimer](../README.md#safety-disclaimer) before connecting.

Choose **Pair two devices** at the top of **Settings** or in the device menu beside **Stop**. Use **Manual Drive** to control two devices together or **Generator → Timing preview** to check a proposed pattern. **Session studio** and **Library** use paired projects while this selection is active. You can try both screens without credentials. With both devices disconnected, choose **Try in simulation** and then **Simulate both**. After stopping, choose **Settings → Back to one device** to leave paired simulation.

[![Pair two devices at the top of Device connection with both tokens saved](screenshots/pair-shortcut.png)](screenshots/pair-shortcut.png)

[![Both devices in Manual Drive](screenshots/paired-drive.png)](screenshots/paired-drive.png)

## Paired Autopilot

Choose **Autopilot** after pairing. Preview a starting pattern, select each motor’s speed range and choose Follow, Inverse, Staggered, Independent or Dynamic. Adjust Glide pulse frequency, direction and length before or during playback. **Stroke −** and **Stroke +** each request one manual pulse and pause automatic pulses. **Finisher** holds both selected maximum speeds and suspends automatic pulses. Both motors receive separate commands. The pattern runs locally without Studio script uploads or script clock comparisons.

[Autopilot controls](../README.md#autopilot) describe the speed relationships. Paired runs ignore the [solo stroke balance](user-guide.md#vacuglide-stroke-limits) and leave it unchanged. Disabled directions, individual opening and rate settings, project rules and the lock after an unconfirmed command still apply. Select **Review reset** on the warning to find the reset control.

## Video with manual Glide control

Choose [Media Center](../README.md#paired-video-controls) after pairing. **Start Ultra** uploads the video’s motion script to AI Ultra only. The media speed, travel and offset settings apply to that script. Use **Start Glide** separately during playback. Its speed slider respects the Glide limit in Settings. The manual stroke buttons work while the Glide motor runs. The video does not trigger valve openings.

`Esc` exits fullscreen and keeps playback unchanged. Use **Stop both** to end video playback and request both device stops. **Stop Glide** leaves Ultra and the video running. A failed seek, a supported hardware stop event, lost connection, pause or video end requests both stops. Verify both devices if a command fails. Resuming starts only the Ultra. The two-script clock check belongs to Studio and does not run during video playback.

## Before a live run

- Check the accessory against Autoblow’s [Ultra screw-on vacuum cap](https://autoblow.com/product/vacuum-cap-for-vacuglide-stroking) and [cap guide](https://autoblowme.com/vacuglide-2/vacuum-cap). The universal cap can obstruct travel inside the powered Ultra.
- Review each model’s speed limit and the Ultra travel range before connecting. Verify each physical stop without body contact. Keep both power controls within reach and close other controllers.
- Enable online mode on both devices. Stop any active run first. VacuPump must be disconnected. Only the Ultra and VacuGlide 2 can be paired.

## Connect, adjust and stop

1. Choose **Pair two devices**. An idle connection to either model can stay open while you add the other.
2. Check each card for a saved token and enter any missing tokens. **Remember new tokens** is optional and uses Windows encryption after both devices pass connection checks. Existing tokens can be replaced in single-device Settings. Choose **Connect pair** to open Manual Drive with both motors idle.
3. Select the two speeds independently. For Ultra travel, drag the endpoints or choose **Low**, **Middle**, **High** or **Full** within the permitted range. **Shared timer** starts off. Its maximum is the shorter of five minutes and the two session limits.
4. Choose **Start both**. PulseDeck checks both button feeds, idle states and closed VacuGlide valves before sending the two commands. The first paired start needs its own approval. An approval for one device cannot authorize a pair.
5. Adjust either motor while running. Changes apply automatically. Hold **Stroke −** or **Stroke +** to request a valve opening. Releasing the button, leaving the controls or losing focus requests closure. The speed controls remain locked during a hold. Dashboard shows both requested speeds and the selected travel range.
6. Choose **Stop both** or press `Esc`. Wait for confirmation before choosing **Settings → Disconnect pair**. Browsing other screens leaves the motors running. Single-device playback becomes available again after disconnecting.

### If either connection fails

A supported pause, mode or speed-down button event on either device requests both stops. Pressing the button again cannot restart the pair. A failed start or adjustment, loss of a button feed, expiry of the shared timer or a PC lock also triggers a stop request. Each device receives its own request so one slow reply cannot hold up the other. PulseDeck checks both motor states and requests closed valves on VacuGlide.

**If a stop is unconfirmed, use the physical controls immediately.** A connection failure can leave a motor running or a valve open. The warning identifies the affected device and blocks a new start. **Retry stop** requests another check and stop attempt. A software timer needs a working computer and network.

## From a prompt to a paired project

1. Select **Generator** after setting up the pair. Choose an example or type an Ultra prompt followed by the Glide speed and valve instructions. **What can I type?** shows examples. **Generate variation** keeps the request and varies the draft.
2. Choose **Open in studio** to edit the draft. Select a phase in the list or drag the timeline. Changing the duration, travel endpoints or pattern recalculates the shared schedule. Set **Valve timing** to **Closed**, **Endpoints**, **Travel direction** or **Timed group**. An interval of three counts every third arrival at each selected endpoint independently. Counters restart at phase boundaries.
3. Resolve any timing or limit issues before playing the simulation or saving to Library. Settings apply to both tracks. A pulse that would extend beyond a phase is skipped and counted beneath the chart. Edit or export the draft if you need to correct it later.
4. **Save to library** updates the project. **Save copy** keeps both versions. Use **Export pair** and **Import** to move a versioned `.pair.pulse.json` project between installations. Imported projects receive a new ID. The file contains settings for both tracks and excludes device credentials and the original prompt. Single-device files remain separate.
5. **Play simulation** runs only the timeline. **Reset** returns to zero. You can open Dashboard during the simulation to view both planned speeds and the active phase. Stop Manual Drive before starting the simulation.

[![Paired Library with saved sessions and three starters](screenshots/paired-library.png)](screenshots/paired-library.png)

## Live Session Studio

Use **Settings → Pair two devices → Connect pair**. Open a paired project in Studio. Simulation remains available with both motors idle. Choose **Start both devices** to request live playback. The confirmation describes the run, the device limits and planned valve openings. A new project or changed limits require a new confirmation. **Confirm every live start** also asks on resume.

[![Paired Session Studio showing both clocks and the pause control in a simulated hardware test](screenshots/paired-live.png)](screenshots/paired-live.png)

*This screenshot uses two simulated service connections. Physical timing has not been verified.*

- **Before motion** — PulseDeck checks both button feeds, validates the project against both sets of limits and confirms idle devices and closed valves. Only the two motor tracks are sent as scripts to Autoblow. The app verifies the identifiers of both paused scripts and disables looping. Both sync offsets are set to zero and can stay at zero after playback. The service retains uploads for [nine days](https://developers.autoblow.com/guides/mcp/).
- **During playback** — Both starts request the same timestamp. The displayed clock difference estimates the gap from concurrent time readings, with an allowance for request travel time. PulseDeck checks again about every 1.5 seconds. A difference over 250 ms, a clock jump or stall, a missed timing deadline, a different script or an interrupted button feed requests a stop on both devices. These are software checks. They cannot establish mechanical synchronization.
- **Valve timing** — Openings use planned Ultra travel and the reported Ultra clock. Scheduling waits for both starts and the first clock check. An opening can be skipped if the window has passed, the previous valve is still busy, the timing is uncertain or a count limit is reached. This can include the first cue at zero. Late requests never extend the scheduled close time. The counters report requests sent and cues skipped during playback.
- **Pause and seek** — **Pause both** requests two stops and checks valve closure. Scrub while paused or select a phase. **Resume both** verifies the same scripts and starts both from the selected point. Skipped sections are not replayed on resume. Rewinding does not trigger an already attempted opening a second time. Counts and elapsed run time remain in effect until a full stop.
- **End the session** — Use **Stop session**, **Stop both** or `Esc` to clear the paused state and enable editing. A supported stop event from either device ends both tracks. It cannot restart them. Check each device independently if the app reports an unconfirmed stop.

### Timing check

Expand **Timing check** under the paired controls while connected. The idle readings reuse the last five successful status requests per device. Leave both devices idle for about 18 seconds to collect a fresh set. This tests the network path without starting motors, uploading scripts or opening valves. It cannot measure a running script gap.

PulseDeck estimates when each device reported its script position using the midpoint of the request and reply. A delayed response can make the estimated lead jump even if the scripts are moving together.

**When to recheck.** PulseDeck asks both devices again if either reply is missing at 500 ms. It also checks again if half the sum of their round trips reaches 250 ms. This is a conservative estimate of how much the request timings could affect the comparison. For example, replies of 568 ms and 33 ms give about 301 ms of possible timing error. The original readings cannot establish a 262 ms lead reliably.

**What happens next.** Only the fresh pair can establish the clock gap once the retry starts. Both attempts share one 1,000 ms deadline. While waiting, PulseDeck requests closure of any active paired valve pulse and skips openings due before the clocks are verified. It never replays a missed opening. Uncertain or missing fresh replies, a verified gap over 250 ms, or a device error cause PulseDeck to request both stops. A physical stop, changed script or lost button feed still interrupts playback immediately.

**Reading the table.** The last six checks are kept in memory. **Recovered** means the fresh pair passed and playback continued. The reply columns and estimated lead refer to that fresh pair. **First check** lists the original response times for comparison. A dash means the reply was still missing when the check finished. **Timing uncertain** means the retry was also too noisy to estimate a gap. A failed check expands the table and keeps the readings visible after the stop. **Motor only** can help compare timing without valve traffic.

[![A simulated Ultra delay recovered while both scripts continued](screenshots/timing-recovered.png)](screenshots/timing-recovered.png)

[![Timing check with a simulated slow reply](screenshots/timing-stop.png)](screenshots/timing-stop.png)

### Full-session timing logs

Choose **Settings → Playback & privacy → Paired timing logs** while idle. This optional setting is separate from playback history and is off on a new profile. Select **Open timing folder** there or in Studio’s **Timing check**. On a standard Windows installation, the folder is `%APPDATA%\PulseDeck\Timing`.

Each confirmed live paired start begins one local JSON Lines file, including attempts that fail during setup. Manual Drive, Session Studio and Media Center share the five-file limit. Studio pauses and resumes stay in the same file. Media Center uses a new file after each pause. Seeking during playback stays in the same file. Simulation and single-device playback do not create logs. Turning logging off leaves existing files in place. Starting a sixth run removes the oldest PulseDeck timing file.

**Automatic Network Check** is an additional opt-in switch under **Playback & privacy**. With both switches on, the helper starts when a live timing log opens and finishes after the last stop and reply rows are saved. A paused Studio session keeps the same check. Automatic checks use the router and two public TCP connections every two seconds, with no additional device requests. The helper runs in a separate process. A missing runtime, blocked probe or failed report never changes playback timing or stop limits.

Choose **Open network reports** in Settings, paired Manual Drive or Studio’s expanded timing check. The matching folder under `%APPDATA%\PulseDeck\NetworkChecks\Paired` has the timing log’s name without `.jsonl`. It rotates with that log. The [report guide](../tools/NetworkCheck/README.md) explains the comparison and its limits. Disabling timing logs turns off automatic checks. Existing files remain.

Open the newest `paired-*.jsonl` file during playback or after a stop. Each complete line is a JSON object. The filename contains the UTC start time. The `tMs` field counts milliseconds from the start of logging, including pauses. The `atMs` field, where available, gives the estimated position in the script. Use `tMs` to compare valve traffic with clock delays across seeks.

| Event | What to look for |
| --- | --- |
| `start` | Mode, app version, start time and up to five prior idle round trips per device. |
| `request` and `reply` | Match by `id`. Each request records its device and operation. Replies include duration in milliseconds, outcome, HTTP status when available, and relevant script times or valve states. A cancelled request can be the unused part of a retry. An `outstanding` line records how long a request had been waiting when the run ended without its reply. |
| `check_start`, `retry` and `check` | Match by `check`. The result distinguishes recovery, timeout, unreliable timing and clock disagreement. Positive `ultraLeadMs` means Ultra is ahead. A missing lead means the app could not establish a gap. |
| `cue` | Planned opening, direction, requested width and whether it was sent or skipped. Compare actual valve requests and replies to see what the app could confirm. |
| `stopping`, `pause`, `resume` and `end` | Stop category, pause or resume position, final counts and any unconfirmed device stops. An interrupted file can lack an end record. |

The logs do not include device tokens, script identifiers, raw requests or responses, project names, media paths or personal ratings. They contain private activity timestamps and device operations. PulseDeck never uploads them. File writes run separately from device control. A log warning means entries may be incomplete. The app makes no extra device requests for logging.

### Personal ratings

In paired Manual Drive select **Rate this pairing** to review the current or most recent confirmed settings. Mark synchrony from 1 to 10 and record resistance separately. Compare one change at a time. The same travel range and speeds within five percentage points of each control count as nearby. This is a search filter, independent of device limits. Matches compare settings only. Review the hold counts alongside the score.

For each valve the app shows the last request duration, total time held and how many opens were acknowledged before release during this run. A hold measures dispatch to release, including automatic release on stop. Neither this timing nor the latest reported valve state measures pressure. Ratings are saved only on request, separately from playback history. Use the trash icon to delete a rating.

[![Pairing ratings with sample data from simulated devices](screenshots/rating-panel.png)](screenshots/rating-panel.png)

## Reading Timing preview

**Top and bottom** uses the upper 20 points of your allowed travel, or less if your range is narrower. With 0–100% travel available and both speed ceilings at 100%, it generates the following prompt.

> 2 min, Ultra speed 10%, travel 80–100%, Glide speed 15%, increase suction at the top, decrease suction at the bottom

The chart opens on **Full session**. Choose **8 seconds** to inspect individual openings at the playhead. The Stroke − and Stroke + counts cover the visible window. The total below the chart covers the whole session. Rows show planned Ultra travel, Ultra speed, VacuGlide speed and the two valve directions. The playhead uses a common clock. Editing this prompt never changes Manual Drive or sends a command.

| Phrase | Interpretation |
| --- | --- |
| `Ultra speed 50%` or `50% speed` | A target of 50% of full Ultra script speed. The chart flags targets above the configured ceiling. |
| `Glide speed 15%` | Independent VacuGlide motor target. Omitting the Glide clause defaults to 15% or the configured ceiling, subject to the 5% script minimum. |
| `top end` or `upper band` | Travel from 80 to 100. A custom range such as `travel 20–80%` sets absolute endpoints. |
| `at the top` and `at the bottom` | The upper and lower turning points. In the example these are 100 and 80. |
| `at the base` | Absolute position 0. A range starting at 80 never reaches it. |
| `increase suction` or `decrease suction` | A proposed Stroke − or Stroke + request, respectively. Openings default to 300 ms. |
| `increase suction every third stroke` | One Stroke − request at every third upper arrival in each moving phase. |
| `decrease suction during recovery` | Reserve the final fifth of each main movement phase, rounded to whole seconds, for a slower Ultra target and one Stroke + request at the start. The speed floor still applies. The overall duration stays fixed. |
| `Glide: speed 18%, alternate stroke minus x3 and stroke plus x2` | Use the Glide vocabulary for timed groups. Put this clause after the Ultra instructions. Choose either timed groups or endpoint instructions in a prompt, then edit each phase separately in Studio. |

The [manufacturer’s script timing guide](https://developers.autoblow.com/guides/mcp/) gives 400 position units per second at full Ultra script speed. In the example, each 20-unit move takes 500 ms. Each 300 ms opening leaves 200 ms for the valve to close before the next cue. Changing the speed to 50% shortens the move to 100 ms, so PulseDeck flags the overlap and blocks live playback. **Wide travel** uses “more suction on the way up, less suction on the way down”. For its 20–80% range at 15% speed, each move takes one second. The plan requests Stroke − on the rise and Stroke + on the return for 800 ms each. **Going up** and **Going down** can be reversed or disabled independently in Studio. The planner shortens the opening to leave at least 200 ms closed before a turn and flags moves too short for a gap. A partial move at a phase boundary can be skipped. Existing endpoint projects retain their taps. A diagram with enough space still cannot predict network latency or mechanical delay.

[![Eight-second view of the Wide travel example](screenshots/preview-direction.png)](screenshots/preview-direction.png)

## What the app can verify

The [Ultra API](https://developers.autoblow.com/reference/http-api-v1-autoblow/) reports the oscillator settings and script time. The [VacuGlide API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) reports motor speed and valve states. Neither supplies the physical measurements needed to verify the Ultra’s position and the pressure at that position. Starts and stops use separate network commands and may occur at different times.

Live control uses the manufacturer’s separate network connections. The app cannot verify physical arrival, valve response delay or pressure at a requested endpoint. A successful timing check only establishes that the planned requests fit. In Media Center, only AI Ultra follows the video. VacuGlide 2 operates manually.
