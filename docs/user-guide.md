# PulseDeck user guide

[Back to PulseDeck](../README.md) · [Connect a device](../README.md#connecting-hardware) · [Paired Mode](paired-devices.md) · [Quick Prompt vocabulary](quick-prompt-words.md)

| I want to… | Go to |
| --- | --- |
| Check what is running or how to stop it | [Live controls](#live-controls) |
| Adjust a device directly | [Manual Drive](#manual-drive) · [VacuGlide 2](#vacuglide-2-controls) · [VacuPump](#vacupump-controls) |
| Preview changing patterns | [Autopilot](#autopilot) |
| Understand a skipped valve request | [VacuGlide stroke limits](#vacuglide-stroke-limits) |
| Create, edit or export a project | [Generator](#generator-and-starter-sessions) · [Session Studio](#session-studio-and-library) · [File formats](#file-formats) |
| Match a video or correct a delay | [Media Center](#media-center) · [Timing fixes](#when-the-timing-feels-wrong) |
| Review local data or connect an assistant | [Privacy](#personal-data) · [MCP planner](#optional-mcp-planner) |

> [!WARNING]
> Read the [safety disclaimer](../README.md#safety-disclaimer) before connecting hardware. Test the physical controls without body contact. Network failures can prevent a stop or leave a valve open. If a stop or release is uncertain, use the physical controls immediately.

## Live controls

### Dashboard

The Dashboard shows elapsed time, the active controls and, when paired, the state of both devices. Use **Session controls** to set single-device limits for sessions, Manual Drive and Autopilot. [Media Center](#media-center) has its own motion settings.

The menu beside **Stop** shows which devices have saved tokens, which are connected and what’s playing. Choose **Manage connections** to open Settings. **Token saved** means PulseDeck has a credential on this PC. Check the connection status separately. **Use another token** lets you try a different one. Changing the saved copy requires **Replace saved token** and a successful connection.

Browsing leaves playback running. Starting another single-device mode checks the new selection and waits for any required confirmation and a verified stop. Canceling leaves the current run alone. **Stop** stays available while idle and highlights during playback or when a device needs attention.

### What does Confirm live playback mean?

Confirm the first live start after connecting. You can pause, resume, seek and play another session within the same approval. Turn on **Settings → Playback & privacy → Confirm every live start** to review every start and resume. Stops never require approval.

PulseDeck asks again for wider speed, travel, vacuum or time limits. Timed and continuous Autopilot, paired playback, untimed Manual Drive and original or custom media playback have separate approvals. Changing valve schedules or manual automation presets and directions can also require approval. If you cancel an automation change, the motor keeps running with automation off.

PulseDeck keeps approvals in memory and clears them on disconnect, connection loss, a device fault, PC lock or sleep.

### Shortcuts and device buttons

| Shortcut | Action |
| --- | --- |
| `Space` | Play or pause when the current mode supports it and a control does not have keyboard focus. |
| `F` | Toggle video fullscreen. |
| `Esc` | Exit video fullscreen. Media Center keeps playing in either view. In Manual Drive, Autopilot or Session Studio, request a stop. |
| `Ctrl + Shift + Space` | Request a global stop while connected. Check Settings for shortcut availability. |

With a working button feed, the **AI Ultra pause button** behaves differently by mode.

| Mode | What a press does |
| --- | --- |
| Single-device Studio or video | Pauses playback. After the pause is confirmed, press again to resume if the same script is still loaded. **Stop** clears the resume point. |
| Single-device Ultra Autopilot | Pauses the pattern and clears the finisher. Once stopped, press again to resume an unchanged pattern. |
| Manual Drive | Ends the run. |
| Paired Mode | Requests both stops. A second press cannot restart the pair. Supported mode and speed-down events on either device also request both stops. |

If a project, video, device state or setting has changed, review playback in the app. Button events require a working network. Never rely on a shortcut, assistant or software timer for emergency control.

## Manual Drive

Choose **Start simulation** with the device disconnected. During a run, changes apply automatically. When you move a slider quickly, PulseDeck combines the changes and uses the latest value.

**Run timer** starts disabled. Enable it before starting to choose 1–300 seconds within the session limit. Changes during playback leave the countdown running. The computer requests a stop at expiry, which requires a working connection.

- **AI Ultra** — Set speed and travel. Low, Middle, High and Full use your allowed range. The display shows selected settings. The API provides no live motor position.
- **VacuGlide 2** — Set motor speed and use the [stroke buttons or automation](#vacuglide-2-controls).
- **VacuPump** — Choose a limit and target, then select **Start hold**. Adjust the target during the hold. The limit stays locked until release. See [VacuPump controls](#vacupump-controls).
- **AI Ultra + VacuGlide 2** — Choose separate speeds, Ultra travel and an optional **Shared timer**. [Paired Manual Drive](paired-devices.md#connect-adjust-and-stop) also lets you [rate the settings](paired-devices.md#personal-ratings).

## Autopilot

1. Select AI Ultra, VacuGlide 2 or the pair. Choose a **Starting pattern** or **Random**. Shuffle to draw another opener. Playback begins with the pattern you preview.
2. Set the speed range, rhythm and optional **Run timer**. For Ultra, set the travel region. For Glide, choose whether to send timed valve requests.
3. Choose **Start simulation**, **Start Autopilot** for a connected device or **Start both** for a connected pair. Without a timer, patterns continue until you pause or stop.

Autopilot plays all 12 patterns in shuffled order before repeating the set, unless the session ends sooner. **Hide preview** conceals the graph, next change and pattern name while leaving the timer, limits and controls visible. Hide it before choosing **Random** for a surprise start. **Show preview** restores the graph during playback.

| AI Ultra | VacuGlide 2 |
| --- | --- |
| [![Autopilot starting pattern menu with a speed graph and travel band for Swell and fade](screenshots/autopilot.png)](screenshots/autopilot.png) | [![VacuGlide Autopilot in simulation with the two valve lanes](screenshots/glide-autopilot.png)](screenshots/glide-autopilot.png) |

### Pattern and rhythm settings

The starting patterns are Gradual build, Rolling wave, Double peak, Staircase, Slow drift, Quick shift, Swell and fade, Descending steps, Heartbeat, Fading echoes, Pendulum and Surge and settle. For a quicker comparison, try **Heartbeat** for paired pulses, **Pendulum** for two alternating speeds or **Fading echoes** for progressively smaller surges.

| Control | What it changes |
| --- | --- |
| **Intensity** | Warm-up, Low, Medium and High set the usual pace within your minimum and maximum speeds. Each device’s limits in Settings still apply. |
| **Stroke area** (Ultra) | Dynamic moves between regions. Full uses the allowed range. Head uses the higher half of that range and Base the lower half. Custom lets you set the exact endpoints. |
| **Edge control** | Gentle shortens the plateau and lengthens the slowdown. Intense reverses that balance. Moderate makes the two intervals similar. |
| **Variability** | All three levels use the full pattern library. Subtle makes smaller timing and speed changes, Varied adds contrast, and Bold changes the pace and dynamic travel more often. |
| **Transitions** | Smooth adds intermediate targets. Abrupt switches directly. Mixed varies the approach between patterns. |
| **Recovery frequency** | Often, Regular and Occasional slow to the minimum speed every one, two or three patterns respectively. Recovery keeps the motor running. |

**Skip** moves to a new pattern. **Finisher** sets each motor to its selected maximum and suspends automatic pulses. Ultra uses the full permitted range unless you chose Custom endpoints. The timer continues. **Return to pattern** picks up where you left off. **Pause** clears the override and freezes the timer.

Use **Profiles** while idle to save or load the settings for each setup. A profile includes the starting pattern and respects current device limits when loaded. PulseDeck remembers preview visibility separately. Reopening the app leaves playback stopped.

### Glide pulses and paired coordination

Automatic pulses default to **Off**. Choose **Occasional** (12 seconds), **Regular** (9 seconds) or **Frequent** (6 seconds). Select **Minus only**, **Plus only** or **Both**. With **Both**, pulses alternate starting with Stroke −. **Pulse length** sets the requested duration for automatic openings and manual taps, from 100 to 1,000 ms.

Change frequency, direction and pulse length while Autopilot runs. A new frequency or direction starts a fresh interval. Changing length takes effect on the next pulse. **Off** cancels future automatic pulses while the motor pattern continues.

**Stroke −** and **Stroke +** each request one manual pulse at the selected length, even with automatic pulses off. A manual press pauses automatic pulses until you choose **Resume pulses** or change frequency. The [rolling limits](#vacuglide-stroke-limits) apply only to automatic requests in standalone playback. Busy or late cues are skipped. The graph shows planned requests.

For a pair, set each motor’s speed range independently. Choose **Follow** for parallel changes, **Inverse** for opposing changes or **Staggered** for a one-step delay. **Independent** selects a separate Glide speed at each step. **Dynamic** rotates between these choices across patterns. Recovery brings Glide to its minimum. Valve requests follow the selected interval independently of Ultra position. **Pause** and **Stop** apply to both devices.

PulseDeck generates patterns on this PC and sends live motor and valve commands through Autoblow’s API. Autopilot works without script uploads or an AI service. Keep PulseDeck open with both the network and button feeds connected. The graphs show planned settings. Physical travel, pressure and exact valve timing cannot be verified from them.

## VacuGlide 2 controls

Set speed from zero to the configured limit. Zero ends a Manual Drive run. Hold **Stroke −** or **Stroke +** using a pointer, touch, Space or Enter. Let go to request closure. The [VacuGlide API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) reports valve state without a pressure or absolute stroke reading.

### VacuGlide stroke limits

Open **Settings → VacuGlide stroke limits** with Glide or the pair selected. **Standalone VacuGlide Autopilot, Studio and Media Center** share two balances. One tracks the net number of confirmed openings. The other tracks net requested open time. Each limit allows 300 ms per count.

**Manual Drive** (including its automatic pulses), **manual Autopilot presses** and **all paired modes** ignore those two balances and leave them unchanged. Returning to standalone playback restores the same allowance.

| Direction | Default count limit | Default net time limit |
| --- | ---: | ---: |
| Stroke + | +3 | +900 ms |
| Stroke − | −5 | −1,500 ms |

**Example starting from zero**

| Action | Net count | Net time | Time available toward Stroke + |
| --- | ---: | ---: | ---: |
| Three 300 ms Stroke + pulses confirmed | +3 | +900 ms | 0 ms |
| One 100 ms Stroke − pulse confirmed | +2 | +800 ms | 100 ms |
| Request another 300 ms Stroke + pulse | +2 | +800 ms | 100 ms, so the pulse is skipped |

A single 900 ms Stroke + pulse from zero uses all the plus time at a count of +1. PulseDeck skips a solo pulse that would exceed either limit. Live balances persist across runs, reconnections and restarts. Simulation uses a separate temporary balance.

The following controls apply in every mode.

- A direction set to zero stays disabled. **Max open (ms)** caps each opening. **Closed gap (ms)** sets a minimum wait after closure. **Openings / min** limits requests over a rolling 60 seconds. Zero leaves each of these three optional timing restrictions off. Project rules still apply.
- Select **Review limits** on a skipped request to highlight the relevant setting.
- An unconfirmed valve command locks both directions. Select **Review reset** to open Settings and highlight **Reset live balance**. Stop playback, check the device and verify both valves report closed. While connected and idle, choose **Reset live balance** and then **Confirm reset**. This clears the lock and solo balance without sending a valve command. Gap and minute restrictions remain in effect.

These values track PulseDeck requests. Actual open time, air volume, pressure and fit are unknown. Commands from another controller are outside the balance. Equal and opposite pulses may have different physical effects.

### Manual Drive automation

In single-device Manual Drive, expand **Vacuum automation**. Select a direction and level. The first pulse is scheduled one interval after the start or last change. Automation is off by default.

| PulseDeck level | Time between open and close requests | Interval |
| --- | --- | --- |
| Off | No pulses | — |
| Low | 300 ms | 12 s |
| Medium | 400 ms | 9 s |
| High | 500 ms | 6 s |

Changing screens, minimizing PulseDeck or switching apps keeps scheduled pulses running. A manual hold turns automation off. Releasing the button, leaving the controls or losing focus ends a manual hold. **Stop** requests a motor stop and checks both valves. A busy controller skips the pulse.

These timings come from the [community VacuGlide remote](https://github.com/driftsyncone/vacuglide-panel/blob/main/src/control.cpp). The manufacturer’s online preset timings and directions are unverified. PulseDeck defaults to Stroke −. [Autopilot](#glide-pulses-and-paired-coordination) has its own pulse settings.

## VacuPump controls

> Verify the pressure on the device. If release fails or you feel discomfort, use the emergency release button or the hose’s quick-connect lever immediately. Learn [both physical release methods](https://autoblowme.com/vacupump/emergency-release) before connecting.

In Manual Drive, choose **Release & stop**, set the target to zero or press `Esc` to request a release. PulseDeck sets the target to zero, checks for a reading within 1 kPa of ambient pressure, then stops the motor and checks its state. The manufacturer’s [manual stop command](https://developers.autoblow.com/reference/http-api-v1-vacupump/) alone can retain vacuum. PulseDeck follows the [documented release sequence](https://developers.autoblow.com/guides/autoblow-js-sdk/).

- **Monitor** — The device target, measured vacuum, planned hold and vacuum limit are separate values. Simulation shows a preview target without a sensor reading. Connected readings are requested once a second. Missing readings and readings at least three seconds old are marked unavailable.
- **Limit and target** — The limit starts at zero for new profiles. Raising it does not start the pump. A hold above the limit blocks playback. When a legacy limit falls between dial steps, the highest selectable target rounds down.
- **Timed sessions** — Enter hold targets in Session Studio and end with **Release**. Timed sessions and pressure projects paired with videos use the [VacuPump sync API](https://developers.autoblow.com/reference/http-api-v1-vacupump/). Their response can differ from manual holds.
- **Units** — The [device range](https://autoblow.com/product/vacupump/) is 0–17 inHg. PulseDeck uses 0.5 inHg steps. The green (0–6), yellow (6.5–10) and red (10.5–17) bands mirror the dial. They do not establish safe pressure levels. The device API uses signed kPa. Older projects preserve their exact kPa values until edited. A stored vacuum magnitude of 5 kPa displays as 1.48 inHg using the [NIST conversion](https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b8).

[![VacuPump hold and release cycle settings](screenshots/pump-intervals.png)](screenshots/pump-intervals.png)

## Generator and starter sessions

Choose a starter in **Library** or create a draft in **Generator**. Each model keeps a separate Studio draft while the app is open. Save a copy before loading a different project.

| Device | Controls | Starter sessions in Library |
| --- | --- | --- |
| AI Ultra | Travel bands per phase, alternating regions, timed holds and a timeline showing planned travel | Travel sequence, Middle waves, Lower intervals, Full range flow |
| VacuGlide 2 | Stroke buttons, optional valve automation, timed valve groups and separate timeline rows for each direction | Valve exchange, Minus intervals, Plus accents, Motor only |
| VacuPump | An interval builder with a target, hold time, release time and cycle count | Pressure check, Short intervals, Even cycles, Timed steps |

### Quick Prompt vocabulary

Choose **What can I type?** to look up a phrase by meaning. **Use example** fills an empty prompt. **Add phrase** extends your prompt. **Replace text** replaces it. **Generate** shows how PulseDeck interpreted your words. **Generate variation** keeps your instructions. **Clear prompt** returns to the manual controls.

Resolve flagged phrases or conflicting limits before choosing **Open in studio**. See the [phrase reference](quick-prompt-words.md) for all patterns, modifiers and endings.

| Try this prompt | What to look for |
| --- | --- |
| `5 minutes, double pulse, shorter recoveries, finish strong` | Two speed pulses per cycle with progressively shorter recovery. The final 30 seconds are part of the five minutes. |
| `10 minutes, progressively faster with occasional random slowdowns and a 45 second finisher` | Increasing speed targets with brief dips and a steady final phase. |
| `5 minutes, build and back off, no breaks, min speed 20%` | Repeated rises and falls without scheduled stops. Choose a minimum below your speed limit. |

A **finisher** or **finale** uses the last 10% by default. It targets the permitted speed ceiling and full allowed Ultra travel, respecting narrower prompt settings. On VacuGlide 2 the final phase keeps both valves closed. A bare `60%` refers to a share of your configured speed limit. `speed 60%` sets a fixed target. Choose a speed range for patterns that vary speed.

### AI Ultra travel and timed holds

| Try this wording | What it means |
| --- | --- |
| `5 min, 6 phases, smooth, alternate low and high, 60%, no breaks` | Switch between the lower and upper regions after each phase. The percentage is a share of your speed limit. |
| `4 min, 20–35% speed, travel 25–65%, smooth` | Use absolute speed targets and position limits. Both travel endpoints must fit within your settings. |
| `max speed, full travel` | Use the current speed ceiling and allowed range. |
| `random travel, ramp up, 6 phases` | Vary the travel regions and raise the target in steps across the moving phases. |
| `6 min, 6 phases, middle, 10 s breaks every 2 phases` | Insert two ten-second holds between six moving phases. The full plan still lasts six minutes. |

Explicit speed and travel limits stay with a saved project. Travel endpoints must be at least ten position points apart. Colored bands show each phase’s requested range. The dot and speed bars come from the planned script. Movement into a new region can start outside its band while remaining within the overall limits. Holds keep the last position. Short moves and integer timing can produce speeds below the target.

[![Generator interpreting a five-minute travel pattern](screenshots/ultra-generator.png)](screenshots/ultra-generator.png)

### VacuGlide valve groups

Speed or pattern instructions alone leave both valves closed. Check group sizes and full-session counts before choosing **Open in studio**.

| Try this wording | PulseDeck interpretation |
| --- | --- |
| `max speed` | Steady speed at the current limit. A speed-only request keeps both valves closed. |
| `5 min, min speed 15%, high speed 35%, smooth` | Absolute targets during movement, with no rests unless requested. If the maximum exceeds your limit, the draft stays in preview. |
| `max suction` or `full minus suction` | One group of five Stroke − requests. This is an app shortcut. The device reports valve state without a pressure reading. |
| `alternate max suction and a couple of Stroke+ (no more than 3)` | Alternate five Stroke − pulses with two Stroke + pulses. Limit Stroke + to three in a row. |
| `alternate Stroke − ×5 and Stroke + ×2, no more than 3 total` | Apply a session-wide Stroke + cap. The last group may contain fewer pulses. |
| `stroke minus, 300 ms every 5 seconds, no breaks` | Request 300 ms open with a 4.7-second closed gap. Phase boundaries can delay or skip an opening. |

Counted groups default to **300 ms open and 3 seconds closed** between pulses. Specify an opening in milliseconds or a closed gap such as `5 s closed` to change the timing. “More suction” selects Stroke − and “less suction” selects Stroke +. A counted single direction runs once unless you ask for alternating groups. Review the timing before live use. Network delay and missed commands can change the result.

A project limit on consecutive pulses spans phases and rests. The controller counts attempts. Only a confirmed opposite opening clears a consecutive run. The count survives live seeks and resuming the same project from a nonzero time.

Starting the project again from zero resets its project counts. The separate [live stroke balance](#vacuglide-stroke-limits) carries over. Save as `.pulse.json` to keep the valve settings and project limits.

### Planning a paired session

In **Settings**, choose **Pair two devices**. To test without hardware, leave both disconnected and choose **Try in simulation**. For a live connection, follow the [paired setup instructions](paired-devices.md#before-a-live-run).

[![Settings showing both devices and their independent limits](screenshots/pair-settings.png)](screenshots/pair-settings.png)

Choose **Every third stroke** in the paired Generator to try this prompt.

> 5 minutes, gradually increase speed from 15% to 35%, alternate between full travel and upper range, Glide speed 20%, increase suction every third stroke, decrease suction during recovery

For other timing options, **Top and bottom** requests taps at turning points. **Wide travel** requests Stroke − as the position increases and Stroke + as it decreases. Edit the directions independently in Studio. See [Reading Timing preview](paired-devices.md#reading-timing-preview) for worked examples of how speed and travel affect the available valve time.

[![Paired Generator showing a prompt and its planned valve events](screenshots/paired-generator.png)](screenshots/paired-generator.png)

## Session Studio and Library

Edit the title, cover, timing and phase order in Studio. Use **Follow phase** to keep the active row in view. Select a phase number to jump to its start in simulation or while paused. You can remove a generated slowdown or countdown from an individual phase.

**Peak %** is a share of full script speed. Edited targets stay fixed. If they exceed the current device limit, playback is blocked. Short moves and rounding can produce a lower speed than the graph shows.

### Reading the valve timeline

Teal marks show Stroke − and purple marks show Stroke +. Each row totals the openings for the whole session. Hover over a mark for its scheduled time. Short pulses appear wider for visibility. These marks show planned commands. The connected readout shows the last valve state reported by the device.

For example, consider a 25-second phase with **First pulse** at 0, **Open for** at 300 ms, **Closed gap** at 3 seconds and **Max pulses** at 2.

| Time from the start of the phase | Planned request |
| --- | --- |
| 0–0.3 s | Open the selected valve for 300 ms. |
| 0.3–3.3 s | Keep both valves closed for three seconds. |
| 3.3–3.6 s | Request the second 300 ms opening. |
| 3.6–25 s | Keep both valves closed while the motor pattern continues. |

Leave **Max pulses** blank to fit as many complete openings as the phase and project rules allow. A zero gap requests a single opening. A repeating gap starts when the valve closes and must be at least one second. The **Valve exchange** starter uses eight phases and 300 ms openings over three minutes, shortened if needed by your session limit.

Speed scripts and individual valve requests travel separately. Keep PulseDeck open during playback. Pausing, stopping, seeking or handing off to another mode cancels pending openings and requests closure. Resuming or seeking skips pulses that already began. Network failures can leave a valve open.

[![Session Studio with separate lanes for each valve direction](screenshots/glide-studio.png)](screenshots/glide-studio.png)

To update an older speed-only phase session, select VacuGlide 2, open the session in Studio and choose **Make Glide copy**. This creates a new draft with short sections and timed openings. It preserves total duration, rest periods and peak settings, restarting speed patterns at new section boundaries. The editor allows up to 100 phases, so very long drafts may need longer sections. Review and save the copy to keep it.

### File formats

| Format | What it preserves |
| --- | --- |
| `.pulse.json` | Editable phases, travel and valve rules, a pressure project or the original imported timeline for one device. |
| `.pair.pulse.json` | The editable phases, timing rules and both tracks of a [paired project](paired-devices.md#from-a-prompt-to-a-paired-project). Use **Export pair**. |
| `.funscript` | Timestamped motion points for AI Ultra or VacuGlide 2. |
| `.csv` | Two columns of motion points, integer milliseconds then position, with no header. |

Motion imports accept increasing timestamps, including points less than 70 ms apart. PulseDeck checks the data and capacity limits before playback. Motion exports already include the current limits. Reapplying limits on import may change the result. Keep a project copy to preserve editable settings and valve instructions. VacuPump exercise JSON is for the device API.

## Media Center

Use **Add videos** to select local files in a supported codec. You can select the video and script together or place them in the same folder. Media Center keeps its own playlist, timing offset and script per video until you remove the entry or close the app. A Studio project never fills a missing pairing automatically. Livestream URLs are unsupported.

PulseDeck prefers exact names such as `Movie.mp4` and `Movie.funscript`. It also checks for a unique match after removing common resolution, frame-rate and release tags. Use **Import script** to resolve an ambiguous match or change files. A failed import clears the old pairing.

For single-device Glide playback, pair a compatible project to use valve timing. A motion file alone controls speed. For VacuPump, use **Import pressure project** and check the vacuum limit.

The default **Original motion** setting sends source points for conversion and can use full speed and travel. Dashboard speed, travel and duration limits do not apply to it. Choose **Sync timing → Custom media limits** to remember separate settings. Limited Ultra playback simplifies short movements and caps speed. Limited Glide playback turns speeds below the [motor threshold](https://developers.autoblow.com/guides/mcp/) into stationary intervals. VacuPump retains its pressure safeguards.

[![Media Center showing a silent test pattern with a matching script](screenshots/media-center.png)](screenshots/media-center.png)

### Playback and seeking

Choose **Play synced** in simulation, **Start device** with one connected device or **Start Ultra** for a connected pair. Drag the timeline to seek. On release, video playback waits for the synchronized device to confirm the new position. Pause before seeking with VacuPump.

Use `F`, the expand button or a double-click on the video to toggle fullscreen. `Esc` exits fullscreen and leaves playback alone, including in windowed mode. Choose **Stop** or **Stop both** to end playback. Audio starts unmuted at 60%. The volume carries across clips until the app closes.

### Paired video controls

With AI Ultra and VacuGlide 2 paired, load a video and a matching Ultra script. **Start Ultra** syncs the Ultra to the video. The Glide remains off. Its controls are beside the video.

- Choose a Glide speed and select **Start Glide**. Speed changes apply during playback. Hold **Stroke −** or **Stroke +** to adjust the valves. Releasing the button requests closure. **Stop Glide** leaves the video and Ultra running.
- In fullscreen, hover over **VacuGlide 2** to expand the controls. Drag the grip to move the panel, or focus the grip and use the arrow keys. Pin the panel to keep it open. **Stop both** stays visible.
- Seeking moves only the Ultra script. Pause, video end, playback interruption and **Stop both** request both stops. Resuming the video leaves Glide off until you start it again. Keep both physical controls accessible.
- To try this without hardware, choose **Try in simulation** during pair setup, then **Play synced** and **Simulate Glide** in Media Center.

[![Paired Media Center with a silent test video and independent Glide speed and stroke controls](screenshots/paired-media.png)](screenshots/paired-media.png)

### When the timing feels wrong

| What you see | What to check |
| --- | --- |
| Playback is unavailable | A compatible script is required. Automatic matching allows a duration difference of up to 2% of the video, capped at five seconds. Valid `metadata.duration` values in seconds can account for a quiet ending. |
| The beginning matches but the ending differs | **Fit to video** is available for timestamped tracks outside the automatic tolerance and within 10% of the video length. It trims the end or holds the final position. Earlier cues keep their timestamps. **Undo fit** restores the pairing. Files on disk stay unchanged. |
| The same delay persists throughout | Pause and adjust the device offset under **Sync timing**. Positive values advance device timing. Offsets may persist on the device. |
| The delay grows or changes after a cut | Check for a different edit, intro or playback speed. Matching durations alone do not establish that the script fits the video. |

## Personal data

- **Local storage** — PulseDeck stores settings, sessions and optional history in `pulse.sqlite` under the Windows application data folder. Videos stay on your PC. PulseDeck runs no analytics.
- **Private mode** — Turning it on clears and disables local playback history. Videos, Autopilot and Manual Drive runs are excluded from history. Saved projects, favorites, preferences, ratings, diagnostic files, exports, MCP drafts and the manufacturer’s records remain separate.
- **Credentials** — **Remember token** saves an encrypted copy using Electron’s `safeStorage` with Windows user encryption. **Forget token** removes the local copy. Revocation at Autoblow is separate. Keep tokens out of prompts, projects, issues and screenshots.
- **Cloud playback** — PulseDeck uploads control scripts to Autoblow with looping disabled. It can reuse a paused upload when the script identifier matches. [Autoblow’s nine-day storage period](https://developers.autoblow.com/guides/mcp/) applies to its copy. Saved local projects have no nine-day expiration. Manual Drive and Autopilot send control commands without uploading scripts.

### Paired diagnostics

Under **Settings → Playback & privacy**, enable **Paired timing logs** to keep the last five live paired runs. **Open timing folder** shows timestamps, reply times, valve activity and stop reasons. These files are separate from playback history, including in private mode. Turn logging off to stop new files and disable automatic checks. Existing files remain until removed or rotated.

**Automatic Network Check** requires timing logs. Every two seconds, the helper checks response times for your router, Cloudflare and Autoblow’s public endpoint. It compares them with the device replies PulseDeck already receives. It runs only during live paired use. A Studio pause keeps the same report. A video pause ends it. Resuming the video starts another report.

Choose **Open network reports** and read `summary.txt` in the newest folder. Automatic reports rotate with the last five timing logs. Standalone 5, 10 or 15 minute reports remain until you remove them. See [Timing check](paired-devices.md#timing-check) and [Network Check](../tools/NetworkCheck/README.md) for help interpreting them.

## Optional MCP planner

Quick Prompt works on its own. To prepare drafts from an external assistant, use PulseDeck’s local Model Context Protocol (MCP) planner for AI Ultra or VacuGlide 2.

1. Open **Generator → MCP drafts**. Copy the configuration shown for this installation into a compatible desktop MCP client. The planner requires Node.js 22.12 or newer. If you move PulseDeck, update the path in the client.
2. Ask the client to use `draft_session` to generate a session or supply specific phases. It writes a `.pulse.json` file to `%APPDATA%\PulseDeck\Drafts`.
3. Return to **MCP drafts**, select **Refresh** and open the draft in Studio for review. Delete unwanted drafts from the folder.

The local planner has no device controls, credential access, playback tools or network calls. Your chosen client may process its conversation externally. PulseDeck does not automatically connect a client or use [Autoblow’s hosted MCP server](https://developers.autoblow.com/guides/mcp/).
