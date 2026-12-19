# PulseDeck

**PulseDeck** is a Windows desktop app for **Autoblow AI Ultra, VacuGlide 2, and VacuPump**. Build a timed session, play a local video with a matching script, or adjust a device in real time. **[Autopilot](#autopilot)** runs AI Ultra, VacuGlide 2 or both together. **Paired Mode** also combines the devices for Manual Drive, Session Studio and video playback with independent Glide controls. You can simulate both tracks before connecting.

Try any device or the pair in simulation without a token. Videos stay on your computer. Live control requires internet access and uses Autoblow’s cloud API for device commands and script uploads.

[Getting started](#getting-started) · [Screenshots](#screenshots) · [Device compatibility](#device-compatibility) · [Paired Mode](#paired-mode) · [Autopilot](#autopilot) · [Generator](#generator-and-starter-sessions) · [Media Center](#media-center) · [Connecting hardware](#connecting-hardware) · [Building from source](#building-from-source) · [License](#license)

## Safety disclaimer

**For adults 18 and older.** PulseDeck controls powered devices that can cause injury. Use it at your own risk. The software is provided as is, without warranty. Follow the manufacturer’s instructions for your model and accessories. App limits, dial colors and previews cannot establish a safe speed, vacuum level or session length.

- **Before use**, test each device without body contact. Verify that you can stop it and release any vacuum without the app. Keep the physical controls within reach. For VacuPump, learn [both emergency release methods](https://autoblowme.com/vacupump/emergency-release).
- **If you feel discomfort, notice unexpected movement or cannot confirm a stop**, use the physical controls immediately and release any vacuum. A network, app or computer failure can leave a device running. Do not wait for a software response.
- **Live paired playback is experimental.** Devices can respond at different times. Check each device independently, even after pressing **Stop both**. See the [paired safety checks](docs/paired-devices.md#before-a-live-run).

## Acknowledgment

Special thanks to the **Autoblow development team** for providing a publicly documented API that makes projects like PulseDeck possible.

PulseDeck is an independent project. It is neither affiliated with nor endorsed by Autoblow.

[Autoblow website](https://autoblow.com/) · [Developer documentation](https://developers.autoblow.com/) · [Community forum](https://forum.autoblow.com/)

## Getting started

The version in [package.json](package.json) also appears in the app and in the Windows file properties of the packaged executable.

- **From source** — Follow [Building from source](#building-from-source) on Windows x64.
- **With a portable build** — Keep the entire application folder together and open `PulseDeck.exe`. The portable build is unsigned.

### Try a session in simulation

1. Open **Settings**, select your model and leave it disconnected. A new profile starts in simulation with private mode on.
2. For AI Ultra or VacuGlide 2, open **Generator** and try `5 min, smooth, 6 phases, 60%, no breaks`. Choose **Generate**, review the draft, then choose **Open in studio**. For single-device drafts the percentage sets a peak relative to your speed limit.
3. In **Session Studio**, adjust the timing or reorder phases. For VacuPump, start here with a hold and release plan. The vacuum limit starts at zero and must cover the requested targets before playback.
4. Use **Save to library** to keep the session. Choose **Play session** on **Dashboard** to preview it. The timeline shows the planned script, so you can check the timing before connecting hardware.

Quick Prompt uses local rules and needs no AI account. Open **What can I type?** for examples, then check the interpretation before saving. See the [Quick Prompt vocabulary](#quick-prompt-vocabulary) or use the [optional MCP planner](#optional-mcp-planner) to create drafts with an external assistant.

## Screenshots

These examples use simulation and a silent test video. Select an image to see it at full size.

[![Dashboard with an AI Ultra session, playback controls and starter sessions](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png)

| [Pair two devices in Settings](#paired-mode) | [Adjust both in Manual Drive](#paired-mode) |
| --- | --- |
| [![Settings showing both devices and their independent limits](docs/screenshots/pair-settings.png)](docs/screenshots/pair-settings.png) | [![Paired Manual Drive with two speed controls, Ultra travel and VacuGlide stroke buttons](docs/screenshots/paired-drive.png)](docs/screenshots/paired-drive.png) |
| **[Paired Generator](#planning-a-paired-session)** | **[Paired Session Studio](#planning-a-paired-session)** |
| [![Paired Generator showing a prompt and its planned valve events](docs/screenshots/paired-generator.png)](docs/screenshots/paired-generator.png) | [![Paired Session Studio with a shared playhead and two motor tracks](docs/screenshots/paired-studio.png)](docs/screenshots/paired-studio.png) |
| **[AI Ultra prompt and generated phases](#quick-prompt-vocabulary)** | **[VacuGlide 2 speed and valve timeline](#vacuglide-2-controls)** |
| [![Generator interpreting a five-minute travel pattern](docs/screenshots/ultra-generator.png)](docs/screenshots/ultra-generator.png) | [![Session Studio with separate lanes for each valve direction](docs/screenshots/glide-studio.png)](docs/screenshots/glide-studio.png) |
| **[VacuPump interval builder](#vacupump-controls)** | **[Media Center and script matching](#media-center)** |
| [![VacuPump hold and release cycle settings](docs/screenshots/pump-intervals.png)](docs/screenshots/pump-intervals.png) | [![Media Center showing a silent test pattern with a matching script](docs/screenshots/media-center.png)](docs/screenshots/media-center.png) |

## Device compatibility

| Model | Manual Drive | Sessions and media | Official guides |
| --- | --- | --- | --- |
| **Autoblow AI Ultra** | Motor speed, travel range and [Autopilot](#autopilot) | Position scripts and live seeking | [Wi-Fi setup](https://autoblowme.com/autoblow-ultra/online-setup) · [API](https://developers.autoblow.com/reference/http-api-v1-autoblow/) |
| **VacuGlide 2** | Motor speed, [Autopilot](#autopilot), [stroke buttons and valve automation](#vacuglide-2-controls) | Speed scripts and live seeking. The device does not offer absolute positioning. | [Wi-Fi setup](https://autoblowme.com/vacuglide-2/online-setup) · [API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) |
| **VacuPump** | Vacuum target, release and optional timer | Pressure projects require sync-capable firmware. Pause before seeking. | [Wi-Fi setup](https://autoblowme.com/vacupump/online-setup) · [API](https://developers.autoblow.com/reference/http-api-v1-vacupump/) · [Emergency release](https://autoblowme.com/vacupump/emergency-release) |

> **Before you connect** — Automated tests use simulated devices. Read [Connecting hardware](#connecting-hardware) before a live run. A network failure can prevent a software stop. Keep the physical power or release control within reach.

## Dashboard

Open the device menu beside **Stop** to see which devices have saved tokens, which are connected and what is running. Choose **Manage connections** to open Settings. When a pair is selected, **Open Manual Drive** takes you to both controls. Stop stays available while idle and is highlighted during playback or when a device needs attention.

Dashboard shows elapsed time, the active controls and a summary of both devices when paired. You can browse without interrupting playback. For single-device runs, switching playback modes checks the new selection and waits for any required confirmation and a verified stop. Canceling leaves the current run alone.

Use **Session controls** to set standalone playback, Autopilot and Manual Drive limits. Media Center has separate motion settings. **Stop** acts on the current run even when you are viewing another screen. `Esc` exits fullscreen without interrupting video. It stops Manual Drive, Autopilot and Session Studio runs.

## Paired Mode

Control one **AI Ultra** and one **VacuGlide 2** together. VacuPump uses a separate pressure interface and runs on its own.

1. Choose **Pair two devices** at the top of **Settings** or from the device menu beside **Stop**. Opening setup leaves both devices idle.
2. To try it without hardware, choose **Try in simulation**. Manual Drive opens with both controls. Choose **Simulate both**, adjust either speed and try holding **Stroke −** or **Stroke +**. Release the button to close the valve. After stopping, choose **Settings → Back to one device** to leave the simulation.
3. For live use, review the [hardware checks](docs/paired-devices.md) first. Put both devices online and confirm the limits in Settings. PulseDeck reuses saved tokens and can keep an idle connection to either model. Enter any missing tokens and choose **Connect pair**. Both motors stay idle.
4. In **Manual Drive**, choose travel, speeds and an optional **Shared timer**. **Start both** requests motion after confirmation. The two commands travel separately, so actual starts can differ.
5. In Manual Drive, **Stop both** or `Esc` requests both stops and valve closure. If a stop is unconfirmed, use the physical controls immediately. Once both stops are confirmed, choose **Settings → Disconnect pair** to return to single-device playback.

### Planning a paired session

With a pair selected in Settings, open **Generator**. Choose **Every third stroke** or enter a prompt such as

> 5 minutes, gradually increase speed from 15% to 35%, alternate between full travel and upper range, Glide speed 20%, increase suction every third stroke, decrease suction during recovery

1. Choose **Generate** to review **Timing preview**. The chart starts on **Full session**. Choose **8 seconds** to inspect individual openings near the playhead. **Top and bottom** requests short taps at turning points. **Wide travel** follows movement, with Stroke − as position increases and Stroke + as it decreases. Change either direction in Studio.
2. **Open in studio** lets you correct timing or limit conflicts. Edit phase duration, Ultra speed and travel, Glide speed and valve timing. The shared playhead follows both tracks. **Play simulation** lets you pause, resume and scrub. Simulation sends no commands, even with both devices online.
3. **Save to library** keeps the two tracks together. Paired Library includes starter projects, saved sessions and import. **Export pair** preserves editable phases and timing rules in a `.pair.pulse.json` file. See the [paired project guide](docs/paired-devices.md) for cue counting, recovery timing and file handling.

### Playing a paired session

Connect both devices in **Settings**, open **Session studio** and choose **Start both devices**. The first start requires confirmation. PulseDeck uploads the two motor scripts separately, verifies both are paused with looping off, sets both sync offsets to zero and requests playback at the same timestamp. The computer sends the valve requests. Keep PulseDeck open.

Use **Pause both** before dragging the playhead. **Resume both** uses that time after rechecking both loaded scripts. **Stop session**, **Stop both** and `Esc` end the run. Changing a project or switching to Manual Drive requires stopping first. In [Media Center](#paired-video-controls), AI Ultra follows the video and VacuGlide 2 has separate manual controls.

In paired **Manual Drive**, choose **Rate this pairing** during or after a run. Save a 1–10 synchrony score and record resistance separately. The comparison shows your confirmed settings and the timing of valve requests. Ratings stay on this PC and never change the controls.

Expand **Timing check** in paired Session Studio for idle response times and the last six playback checks. When replies are slow or their timing is unreliable, PulseDeck asks both devices for a fresh reading within the same one-second deadline. Only the fresh pair can pass that check. **Recovered** means playback continued with verified script times. Valve cues missed during that wait are skipped. The 250 ms clock gap limit still applies.

To keep a [full timing log](docs/paired-devices.md#full-session-timing-logs), turn on **Settings → Playback & privacy → Paired timing logs**. Use **Open timing folder** in Settings or the expanded Timing check to inspect the last five live paired runs.

### Automatic Network Check

To investigate delayed replies, turn on **Paired timing logs** and **Automatic Network Check** under **Settings → Playback & privacy**. Live paired runs in Manual Drive, Session Studio and Media Center start a background check. A Studio pause keeps the same report. A video pause ends the report and resuming starts a new one. Use **Open network reports** in Settings, Manual Drive or Studio’s **Timing check**. Open the newest folder and read `summary.txt`.

The [Network Check utility](tools/NetworkCheck/README.md) measures the router, Cloudflare and Autoblow’s public endpoint every two seconds. It uses the status replies PulseDeck already receives. Simulation, idle connections and single-device playback do not start it. Check results never change playback or stop limits. See [issue #1](https://github.com/adambraly/PulseDeck/issues/1) for the investigation into intermittent AI Ultra delays.

**Hardware timing is unverified.** The clock difference shown in Studio compares the two reported script times. Physical position and pressure are unavailable. Network delays can cause missed cues or prevent a software stop. Test without body contact and keep both physical controls within reach. See [paired playback and timing limits](docs/paired-devices.md#live-session-studio) for details.

## Session Studio and Library

Edit a session’s title, cover, phase order and timing in Studio. Save a copy in **Library** before loading another draft. Pick the file format according to what you want to keep.

| Format | Use it for |
| --- | --- |
| `.pulse.json` | An editable PulseDeck project, including phase settings or the original imported timeline. Use a pressure project for VacuPump. |
| `.funscript` | A timestamped motion track for AI Ultra or VacuGlide 2. |
| `.csv` | Motion points in two columns, integer milliseconds followed by position, without a header. |

Motion imports accept increasing timestamps, including points less than 70 ms apart. PulseDeck checks for malformed points and capacity limits before playback. Motion exports include the current limits, so importing one and applying limits again can change the result. Keep a project copy for editing.

## Media Center

Media Center has its own playlist and timing offset. Each video keeps its own playback position and paired script until you remove it or close the app. The current Studio session cannot supply a missing video script.

1. Choose **Add videos**. For automatic pairing, put files such as `Movie.mp4` and `Movie.funscript` in the same folder. You can also select videos and scripts together.
2. Check the paired filename and duration. An exact name takes priority. PulseDeck can also match a unique file after removing common resolution, frame-rate and release tags. Use **Import script** to resolve ambiguous matches or select a different file. A failed import clears the old pairing.
3. Choose **Play synced** in simulation, **Start device** with one connected device or **Start Ultra** in Paired Mode. Drag the timeline to seek. When you release the slider the video waits for the synchronized device to confirm the new position. Pause before seeking with VacuPump.

### Paired video controls

With AI Ultra and VacuGlide 2 paired, load a video and a matching Ultra script. **Start Ultra** syncs the Ultra to the video. The Glide remains off. Its controls are beside the video.

- Choose a Glide speed and select **Start Glide**. Speed changes apply during playback. Hold **Stroke −** or **Stroke +** to adjust the valves. Releasing the button requests closure. **Stop Glide** leaves the video and Ultra running.
- In fullscreen, hover over **VacuGlide 2** to expand the controls. Drag the grip to move the panel, or focus the grip and use the arrow keys. Pin the panel to keep it open. **Stop both** stays visible.
- Seeking moves only the Ultra script. Pause, video end, playback interruption and **Stop both** request both stops. Resuming the video leaves Glide off until you start it again. Keep both physical controls accessible.
- To try this without hardware, choose **Try in simulation** during pair setup, then **Play synced** and **Simulate Glide** in Media Center.

[![Paired Media Center with a silent test video and independent Glide speed and stroke controls](docs/screenshots/paired-media.png)](docs/screenshots/paired-media.png)

### When the timing feels wrong

| What you see | What to check |
| --- | --- |
| Playback is unavailable | A compatible script is required. Automatic matching allows a duration difference of up to 2% of the video, capped at five seconds. Valid `metadata.duration` values in seconds can account for a quiet ending. |
| The beginning matches but the ending differs | **Fit to video** is available for timestamped tracks outside the automatic tolerance and within 10% of the video length. It trims the end or holds the final position. Earlier cues keep their timestamps. **Undo fit** restores the pairing. Files on disk stay unchanged. |
| The same delay persists throughout | Pause and adjust the device offset under **Sync timing**. Positive values advance device timing. Offsets may persist on the device. |
| The delay grows or changes after a cut | Check for a different edit, intro or playback speed. Matching durations alone do not establish that the script fits the video. |

**Original motion** is the default for motion files. It sends the source points for conversion and can use full speed and travel. Dashboard speed, travel and duration limits do not apply to original motion. Choose **Sync timing → Custom media limits** for separate, remembered speed and travel settings. The limited Ultra path simplifies short moves and caps speed. VacuPump retains its pressure safeguards.

Use `F`, the expand button or a double-click on the video to enter or leave fullscreen. `Esc` exits fullscreen. It leaves the video, its position and device playback alone in either view, even while browsing other screens. To end playback, choose **Stop** or **Stop both**. Audio starts unmuted at 60%. The volume carries across clips until the app closes. Media Center plays local files in supported codecs and does not accept livestream URLs.

## Autopilot

Select **Autoblow AI Ultra**, **VacuGlide 2** or **Pair two devices** in Settings, then open **Autopilot**. For a pair without hardware, choose **Try in simulation** first. Use **Start simulation** to preview the changing pattern. **Start Autopilot** runs one connected device. **Start both** runs the pair. Set a **Run timer** before starting if you want a time limit. With the timer off, the patterns continue until you pause or stop.

**Starting pattern** sets the first pattern only. Choose any of the 12 options to preview its speed and travel, or choose **Random** and use the shuffle button for another draw. Start plays the pattern you previewed. Autopilot then changes patterns automatically, using all 12 in a shuffled order before repeating the set. The timer can end a session earlier.

[![Autopilot starting pattern menu with a speed graph and travel band for Swell and fade](docs/screenshots/autopilot.png)](docs/screenshots/autopilot.png)

**Hide preview** keeps the timer, limits and controls visible while hiding the graphs, upcoming changes and active pattern name. For a surprise start, hide the preview before choosing **Random**. Choose **Show preview** at any time to see the current pattern without restarting it. PulseDeck remembers this preference separately from your saved profiles.

The original six patterns are Gradual build, Rolling wave, Double peak, Staircase, Slow drift and Quick shift. Swell and fade peaks in the middle, while Descending steps peaks early. Heartbeat groups short pulses in pairs. Fading echoes makes each surge smaller. Pendulum swings between two speeds. Surge and settle eases into a steadier pace after the peak.

PulseDeck generates timed patterns locally. It sends speed and travel changes through the [Ultra oscillator API](https://developers.autoblow.com/reference/http-api-v1-autoblow/) and motor targets and valve requests through the [VacuGlide API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/). Keep PulseDeck open and each device online with its button feed connected. Autopilot uses no AI service or script uploads. The chart shows planned motor speeds and, for Ultra, travel. Valve marks show scheduled requests. Timing, pressure and physical position can differ from the plan.

| VacuGlide 2 | AI Ultra + VacuGlide 2 |
| --- | --- |
| [![VacuGlide Autopilot in simulation with the two valve lanes](docs/screenshots/glide-autopilot.png)](docs/screenshots/glide-autopilot.png) | [![Paired Autopilot simulation with independent speed tracks and Dynamic coordination](docs/screenshots/paired-autopilot.png)](docs/screenshots/paired-autopilot.png) |

**VacuGlide 2** varies motor speed. Automatic pulses start off. Before starting, choose Occasional (12 seconds), Regular (9 seconds) or Frequent (6 seconds), then select Minus only, Plus only or Both. Both alternates directions, beginning with Stroke −. Pulse length sets the requested time for automatic openings and manual taps, from 100 to 1,000 ms. A tap pauses automation until you choose **Resume pulses**. Busy, late or [limited](#vacuglide-stroke-limits) requests are skipped.

**Paired Autopilot** gives each motor a separate speed range. Follow moves their speeds together. Inverse slows Glide as Ultra speeds up. Staggered follows one speed step behind. Independent chooses a separate Glide target at each change. Dynamic rotates between these approaches across patterns. Recovery brings Glide to its minimum. Coordination applies to motor targets. Valve requests follow the selected interval, independently of physical Ultra position. **Pause** and **Stop** apply to both devices.

| Control | What it changes |
| --- | --- |
| **Intensity** | Warm-up, Low, Medium and High set the usual pace within your minimum and maximum speeds. Each device’s limits in Settings still apply. |
| **Stroke area** (Ultra) | Dynamic moves between regions. Full uses the allowed range. Head uses the higher half of that range and Base the lower half. Custom lets you set the exact endpoints. |
| **Edge control** | Gentle shortens the plateau and lengthens the slowdown. Intense reverses that balance. Moderate makes the two intervals similar. |
| **Variability** | All three levels use the full pattern library. Subtle makes smaller timing and speed changes, Varied adds contrast, and Bold changes the pace and dynamic travel more often. |
| **Transitions** | Smooth adds intermediate targets. Abrupt switches directly. Mixed varies the approach between patterns. |
| **Recovery frequency** | Often, Regular and Occasional slow to the minimum speed every one, two or three patterns respectively. Recovery keeps the motor running. |

Adjust the motion and rhythm while playing. **Skip** moves to a different pattern. **Finisher** uses each selected motor maximum, suspends automatic pulses and respects Custom endpoints on Ultra. **Return to pattern** picks up where you left off. The timer keeps counting during the override. **Pause** clears the override and freezes the timer. **Stop** ends the run. Browsing another page leaves the current run alone.

While idle, use **Profiles** to save, replace, load or delete settings on this PC. Each setup has its own profiles. Loading a profile applies current device limits and leaves the motors idle. Profiles save the starting pattern, including the Random option. PulseDeck remembers your controls across launches. It never restores an active run or finisher.

## Manual Drive

Choose **Start simulation** or confirm a live start once. Adjustments apply automatically during the run. Rapid changes are combined so the latest setting takes priority. The run continues while you browse.

- **AI Ultra** — Set motor speed and select Low, Middle, High or Full range within the allowed travel. The controls display your settings. The API does not report live motor position.
- **VacuGlide 2** — Set motor speed, hold either stroke button or select a direction and level for [vacuum automation](#vacuglide-2-controls).
- **VacuPump** — Choose a limit and a target, then select **Start hold**. The target can change during the hold. The limit stays locked until release. No script or timer is required.

**Run timer** defaults to off. Enable it before starting to choose 1–300 seconds within the session limit. Changing controls does not reset the countdown. The computer requests a stop at expiry, so a loss of power or connectivity can prevent it.

## VacuPump controls

To request a release, choose **Release & stop**, set the target to zero or press `Esc`. PulseDeck sets the target to zero, checks for a reading within 1 kPa of ambient pressure, then stops the motor and checks its state. The manufacturer’s [manual stop command](https://developers.autoblow.com/reference/http-api-v1-vacupump/) alone can retain vacuum. PulseDeck follows the [documented release sequence](https://developers.autoblow.com/guides/autoblow-js-sdk/).

> Verify the pressure on the device. If release fails or you feel discomfort, use the emergency release button or the hose’s quick-connect lever immediately. Learn [both physical release methods](https://autoblowme.com/vacupump/emergency-release) before connecting.

- **Monitor** — The device target, measured vacuum, planned hold and vacuum limit are separate values. Simulation shows a preview target without a sensor reading. Connected readings are requested once a second. Missing readings and readings at least three seconds old are marked unavailable.
- **Limit and target** — The limit starts at zero for new profiles. Raising it does not start the pump. A hold above the limit blocks playback. When a legacy limit falls between dial steps, the highest selectable target rounds down.
- **Timed sessions** — Enter hold targets in Session Studio and end with **Release**. Timed sessions and pressure projects paired with videos use the [VacuPump sync API](https://developers.autoblow.com/reference/http-api-v1-vacupump/). Their response can differ from manual holds.
- **Units** — The [device range](https://autoblow.com/product/vacupump/) is 0–17 inHg. PulseDeck uses 0.5 inHg steps. The green (0–6), yellow (6.5–10) and red (10.5–17) bands mirror the dial. They do not establish safe pressure levels. The device API uses signed kPa. Older projects preserve their exact kPa values until edited. A stored vacuum magnitude of 5 kPa displays as 1.48 inHg using the [NIST conversion](https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b8).

## Connecting hardware

1. Review the manufacturer's instructions and verify an independent physical stop or release without body contact. Close other controllers and keep the physical control within reach.
2. In **Settings**, choose the model, put the device online and enter the device token directly. Use the [Wi-Fi setup guide for your model](#device-compatibility) if needed.
3. Choose **Connect**. Check the model, firmware, status and limits. Connecting does not start playback. Review the confirmation before a live start.
4. Test a short run without body contact. Check stopping and release on the hardware itself before relying on any controls.

**Playback can continue after a network, computer or app failure.** If a software stop is unconfirmed, use the physical control immediately. In Paired Mode, a supported pause, mode or speed-down button event on either device requests both stops. Those events depend on a working network. Never rely on a keyboard shortcut, an assistant or a software timer for emergency control.

| Shortcut | Action |
| --- | --- |
| `Space` | Play or pause when a control does not have keyboard focus. |
| `F` | Toggle video fullscreen. |
| `Esc` | Exit fullscreen without stopping Media Center. Stop a Session Studio, Autopilot or Manual Drive run. |
| `Ctrl + Shift + Space` | Request a global stop while connected. Check Settings for shortcut availability. |

### What does Confirm live playback mean?

**Settings → Playback & privacy → Confirm every live start** defaults to off. The first connection notice explains Autoblow’s storage period. You can review that notice in Settings. The first live start after connecting still requires confirmation. You can pause, resume, seek and play another session within the approved limits without repeating it. Approvals stay in memory and end at disconnect, a lost connection, a device fault, or PC lock or sleep.

PulseDeck asks before expanding the approved speed, travel, vacuum or time limits. Timed and continuous Autopilot, Paired Mode, untimed Manual Drive and original or custom media playback have separate approvals. A different valve schedule or a new manual automation preset or direction needs review. Canceling an automation change leaves the motor running with automation off. Enable **Confirm every live start** to request confirmation on every start and resume. Emergency stops never require confirmation.

**AI Ultra pause button in single-device mode** — With the button feed online, press Pause to pause the active Studio session or paired video. Once the pause is confirmed, press again to resume from that point. PulseDeck checks that the same script is still loaded. If the project, video, device state or settings have changed, review playback in the app. **Stop** clears the resume point. `Esc` preserves it for video. In Autopilot, Pause suspends the pattern and clears the finisher. Press again after the stop is confirmed to resume an unchanged pattern. In Manual Drive the button ends the run. In Paired Mode it stops both devices and a second press cannot restart them.

Scripted playback uses Autoblow’s cloud service even when the PC and device share a Wi-Fi network. PulseDeck uploads the control script with looping disabled. When the device still has the same script paused and its identifier matches, PulseDeck can reuse that upload. **The nine-day storage period applies to the copy at Autoblow.** Local videos stay on the PC, and saved PulseDeck projects have no nine-day expiration. Manual Drive and Autopilot send control commands without uploading a session script.

The Ultra reports script time. The preview estimates position from the script. On VacuGlide 2, the limited playback mode turns very slow movements below the [motor’s operating threshold](https://developers.autoblow.com/guides/mcp/) into stationary intervals.

[What the API reports](docs/device-api.md) · [Example Ultra exchange](docs/examples/ultra-playback.json) · [Proposed local control design](docs/local-control.md)

## Generator and starter sessions

Choose a starter in **Library** or build a new session in **Generator**. The selected model determines the available controls and Studio timeline.

| Device | Controls | Starter sessions in Library |
| --- | --- | --- |
| AI Ultra | Travel bands per phase, alternating regions, timed holds and a timeline showing planned travel | Travel sequence, Middle waves, Lower intervals, Full range flow |
| VacuGlide 2 | Stroke buttons, optional valve automation, timed valve groups and separate timeline rows for each direction | Valve exchange, Minus intervals, Plus accents, Motor only |
| VacuPump | An interval builder with a target, hold time, release time and cycle count | Pressure check, Short intervals, Even cycles, Timed steps |

Each device keeps its own Studio draft while the app is open. Save it to Library to keep it across restarts. Limits and custom media settings can be adjusted separately for each model. Settings shows **Token saved** independently from connection status. **Use another token** lets you try a different credential without overwriting the saved one unless you select **Replace saved token** and connect successfully.

### Quick Prompt vocabulary

In **Generator**, select **What can I type?** to search phrases by meaning. **Use example** fills an empty prompt. **Add phrase** appends a pattern, pace, modifier or ending. **Replace text** replaces the whole prompt. **Generate** previews the interpretation, **Generate variation** keeps your instructions and **Clear prompt** returns to the manual controls. Resolve any flagged words or conflicting limits before opening the draft in Studio. See the [phrase reference](docs/quick-prompt-words.md) for more examples.

| Try this prompt | What to look for |
| --- | --- |
| `5 minutes, double pulse, shorter recoveries, finish strong` | Two speed pulses per cycle with progressively shorter recovery. The final 30 seconds are part of the five minutes. |
| `10 minutes, progressively faster with occasional random slowdowns and a 45 second finisher` | Increasing speed targets with brief dips and a steady final phase. |
| `5 minutes, build and back off, no breaks, min speed 20%` | Repeated rises and falls without scheduled stops. Choose a minimum below your speed limit. |

A **finisher** or **finale** uses the last 10% by default. It targets the permitted speed ceiling and full allowed Ultra travel, respecting narrower prompt settings. On VacuGlide 2 the final phase keeps both valves closed. A bare `60%` refers to a share of your configured speed limit. `speed 60%` sets a fixed target. Choose a speed range for patterns that vary speed.

In Studio, **Follow phase** keeps the active row in view as you play or seek. Select a phase number to jump to its start in simulation or while paused. You can remove a generated slowdown or countdown from an individual phase. **Peak %** shows the requested peak as a percentage of full script speed. Edited targets stay fixed and playback is blocked if they exceed your limit.

<details>
<summary><strong>AI Ultra · Travel ranges and timed holds</strong></summary>

| Try this wording | What it means |
| --- | --- |
| `5 min, 6 phases, smooth, alternate low and high, 60%, no breaks` | Switch between the lower and upper regions after each phase. The percentage is a share of your speed limit. |
| `4 min, 20–35% speed, travel 25–65%, smooth` | Use absolute speed targets and position limits. Both travel endpoints must fit within your settings. |
| `max speed, full travel` | Use the current speed ceiling and allowed range. |
| `random travel, ramp up, 6 phases` | Vary the travel regions and raise the target in steps across the moving phases. |
| `6 min, 6 phases, middle, 10 s breaks every 2 phases` | Insert two ten-second holds between six moving phases. The full plan still lasts six minutes. |

Explicit speed and travel limits stay with a saved project. Travel endpoints must be at least ten position points apart. Colored bands show each phase’s requested range. The dot and speed bars come from the planned script. Movement into a new region can start outside its band while remaining within the overall limits. Holds keep the last position. Short moves and integer timing can produce speeds below the target.

</details>

### VacuGlide stroke limits

Open **Settings → VacuGlide stroke limits** with VacuGlide 2 or the pair selected. The same limits cover Autopilot, Manual Drive, Studio playback including generated plans, and Media Center. Project restrictions can further reduce available openings. The chart can include requests that the live limits skip.

- **Stroke +** defaults to +3 and **Stroke −** to −5. Set either limit to zero to disable that direction. Each confirmed opening changes the signed count by one. Each direction also has a net time limit of 300 ms per count, initially +900 ms and −1,500 ms.
- Both limits apply. Three 300 ms plus openings put the balance at +3 and +900 ms. One 100 ms minus opening brings it to +2 and +800 ms. Only 100 ms is then available toward plus. A single 900 ms plus hold from zero uses all the plus time even though the count is only +1.
- A hold requests closure at the remaining allowance. A timed request that would exceed it is skipped. **Max open (ms)** caps individual openings. **Closed gap (ms)** adds a minimum wait after confirmed closure. **Openings / min** caps requests across both directions in a rolling 60 seconds. Zero leaves each of these extra restrictions off.
- Live balance persists on this PC across modes, runs, reconnections and restarts. Simulation has its own temporary balance and shares the configured limits. An unconfirmed opening or closure locks new requests. Check the device and valves, then use **Reset live balance** while connected and idle. Resetting clears the two balances for the selected environment and preserves the gap and minute restrictions. It sends no valve command.

These values track PulseDeck requests, including how long you hold a button. They cannot measure actual open time, air volume, pressure or fit. A command from another controller is outside the balance. Opposite openings of equal length may have different physical effects. Network delays can affect closure.

### VacuGlide 2 controls

The remote’s speed slider runs from zero to the configured limit. Zero ends a run. Hold **Stroke −** or **Stroke +** with a pointer, touch, Space or Enter. Releasing the button requests valve closure. These commands control individual valves. The device reports valve state without a pressure or absolute stroke measurement.

<details>
<summary><strong>Manual Drive · Vacuum automation</strong></summary>

Expand **Vacuum automation** to select a direction and level. Automation is off by default. With a level selected, the first pulse is scheduled one interval into the run or after the last change. A manual hold, losing focus or leaving Manual Drive turns automation off and requests closure. Browsing leaves motor speed alone. Stop requests a motor stop and checks both valves. A network or application failure can leave a valve open. Keep the physical power control accessible and verify operation without body contact first.

| PulseDeck level | Time between open and close requests | Interval |
| --- | --- | --- |
| Off | No pulses | — |
| Low | 300 ms | 12 s |
| Medium | 400 ms | 9 s |
| High | 500 ms | 6 s |

These presets use timing values from the [community VacuGlide remote](https://github.com/driftsyncone/vacuglide-panel/blob/main/src/control.cpp). Autoblow's public API documents individual valve commands. The exact timing and direction of the manufacturer's online presets are unverified. PulseDeck defaults to Stroke − and lets you select Stroke + independently. Actual valve timing depends on network and device response. A busy controller skips a pulse instead of queuing it. These particular presets apply only to single-device Manual Drive. Autopilot has its own pulse settings.

</details>

<details>
<summary><strong>Generator · Valve instructions and limits</strong></summary>

A pace or pattern on its own only controls the motor. Check the group sizes and full-session counts before choosing **Open in studio**.

| Try this wording | PulseDeck interpretation |
| --- | --- |
| `max speed` | Steady speed at the current limit. A speed-only request keeps both valves closed. |
| `5 min, min speed 15%, high speed 35%, smooth` | Absolute targets during movement, with no rests unless requested. If the maximum exceeds your limit, the draft stays in preview. |
| `max suction` or `full minus suction` | One group of five Stroke − requests. This is an app shortcut. The device reports valve state without a pressure reading. |
| `alternate max suction and a couple of Stroke+ (no more than 3)` | Alternate five Stroke − pulses with two Stroke + pulses. Limit Stroke + to three in a row. |
| `alternate Stroke − ×5 and Stroke + ×2, no more than 3 total` | Apply a session-wide Stroke + cap. The last group may contain fewer pulses. |
| `stroke minus, 300 ms every 5 seconds, no breaks` | Request 300 ms open with a 4.7-second closed gap. Phase boundaries can delay or skip an opening. |

The default counted group requests **300 ms open and 3 seconds closed** between pulses. Specify an opening in milliseconds or a closed gap such as `5 s closed` to change the timing. “More suction” selects Stroke − and “less suction” selects Stroke +. A counted single direction runs once unless you ask for alternating groups. Review the timing before live use. Network delay and missed commands can change the result.

A limit on consecutive pulses spans phases and rests. The playback controller counts attempted requests and only clears a run after the opposite opening is confirmed. It keeps the allowance during live seeks and when resuming the same project from a nonzero time. A fresh start from the beginning resets the counts. Save as a **.pulse.json** project to preserve the rules. A motion-only export loses the valves and their limits. Absolute speed targets use integer script points, so some fixed speeds round down. The graph shows requested speed.

</details>

<details>
<summary><strong>Session Studio · Reading the valve timeline</strong></summary>

Teal marks show Stroke − and purple marks show Stroke +. Each row totals the openings for the whole session. Hover over a mark for its scheduled time. Short pulses appear wider for visibility. These marks show planned commands. The connected readout shows the last valve state reported by the device.

All times in a phase description start from the beginning of that phase. For a 25 s phase with **First pulse** at 0, **Open for** at 300 ms, **Closed gap** at 3 s and **Max pulses** at 2, the valve opens immediately for 0.3 s. It opens again from 3.3 to 3.6 s. Both valves then stay closed for the remaining 21.4 s while the speed pattern continues. Leaving **Max pulses** blank allows all complete pulses that fit, subject to any prompt limits.

A zero gap requests a single opening. A repeating gap starts when the valve closes and must be at least one second. Only complete openings are scheduled. The default Valve exchange example spans three minutes with eight phases and 300 ms opening requests. A shorter session limit reduces its duration.

Autoblow's [VacuGlide API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) handles speed scripts and individual valve requests separately. PulseDeck sends the latter while the confirmed script plays. Keep the app open. A pause, stop, seek or handoff cancels pending openings and requests closure. Seeking or resuming skips pulses that already began. Network delays affect timing and a failed connection could leave a valve open. Check the physical controls independently before live use.

Save a **.pulse.json** project for editable valve or travel settings. Funscript and CSV export only motion points. In Media Center, explicitly pair a compatible project to use its valve timing. An ordinary motion file never adds valve automation. VacuPump uses hold and release projects. Exported exercise JSON is for the device API.

To update an older speed-only phase session, select VacuGlide 2, open the session in Studio and choose **Make Glide copy**. This creates a new draft with short sections and timed openings. It preserves total duration, rest periods and peak settings, restarting speed patterns at new section boundaries. The editor allows up to 100 phases, so very long drafts may need longer sections. Review and save the copy to keep it.

</details>

## Personal data

- **On your PC** — PulseDeck keeps settings, sessions and optional history in `pulse.sqlite` under the Windows application data folder. The app does not upload local videos or run analytics.
- **Private mode** — Clears and disables local playback history. Video sessions, Autopilot and manual runs are excluded from history. Saved projects, favorites, preferences, exports, MCP drafts and records held by the manufacturer remain separate.
- **Device tokens** — Choose **Remember token** to keep an encrypted copy for the next connection. PulseDeck uses Electron’s `safeStorage` with Windows user encryption. **Forget token** removes the local copy. It does not revoke the token at Autoblow. Keep tokens out of prompts, project files, issues and screenshots.
- **Automatic Network Check** — Off by default. When enabled, the helper makes public TCP connections during live paired sessions. Its reports rotate with the last five timing logs, including in private mode. Disabling timing logs also disables automatic checks. Separately launched 5, 10 or 15 minute checks remain until you remove them.
- **Paired timing logs** — Off by default. When enabled, these local files include the time of each live paired run, response times, valve activity, and stop reasons. They are separate from playback history, including in private mode. Turn logging off to stop creating files. Delete existing logs from the timing folder.
- **At Autoblow** — The service can log commands. Autoblow documents [nine-day script storage](https://developers.autoblow.com/guides/mcp/) and a [nine-day lifetime for VacuPump script tokens](https://developers.autoblow.com/reference/http-api-v1-vacupump/). See the [manufacturer’s privacy policy](https://autoblow.com/privacy/).

## Optional MCP planner

Quick Prompt works on its own. To prepare drafts from an external assistant, use PulseDeck’s local Model Context Protocol (MCP) planner for AI Ultra or VacuGlide 2.

1. Open **Generator → MCP drafts**. Copy the configuration shown for this installation into a compatible desktop MCP client. The planner requires Node.js 22.12 or newer. If you move PulseDeck, update the path in the client.
2. Ask the client to use `draft_session` to generate a session or supply specific phases. It writes a `.pulse.json` file to `%APPDATA%\PulseDeck\Drafts`.
3. Return to **MCP drafts**, select **Refresh** and open the draft in Studio for review. Delete unwanted drafts from the folder.

The local planner has no device controls, credential access, playback tools or network calls. Your chosen client may process its conversation externally. PulseDeck does not automatically connect a client or use [Autoblow’s hosted MCP server](https://developers.autoblow.com/guides/mcp/).

## Building from source

PulseDeck uses Electron, React and TypeScript. Use Windows x64 and Node.js 24. Run these commands from the repository root.

```powershell
npm ci
npm start
```

If Electron needs its runtime downloaded, run `node node_modules/electron/install.js` once.

Use the .NET 10 SDK to package the Windows app with Network Check. The helper requires the x64 .NET 10 Desktop Runtime on the target PC. PulseDeck continues to work if the helper is unavailable. For development, run `dotnet publish tools/NetworkCheck -c Release -o release/PulseDeck` once before using Network Check with `npm start`.

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Check the desktop and renderer code. |
| `npm test` | Run the timing, device simulation and planner tests. |
| `npm run smoke` | Exercise the desktop interface with a temporary profile and simulated hardware. |
| `npm run package` | Typecheck, test and assemble the app and Network Check in `release/PulseDeck`. |
| `node tests/smoke.cjs --packaged` | Exercise the packaged executable. |

Use `node tests/smoke.cjs --packaged --paired` to exercise Paired Mode in a temporary profile with simulated devices. Place a silent 30-second WebM at `test-output/paired.webm` to include paired player and fullscreen controls in this test. Add `--network` to test automatic reports with real network checks and the same simulated devices. Other checks include `--glide-pilot` for VacuGlide and paired Autopilot with shared stroke limits, `--autopilot` for single-Ultra controls, `--live` for simulated confirmations and Ultra buttons, `--tokens` for saved credentials, `--words` for interpretation, `--guide` for prompt help, `--timeline` for Studio and `--sweep` for the single-device screens.

To include the video playback checks, create a three-second silent test clip with FFmpeg before running the interface tests.

```powershell
New-Item -ItemType Directory -Force test-output
ffmpeg -f lavfi -i testsrc2=size=640x360:rate=24 -t 3 -an -c:v libvpx-vp9 test-output/clip.webm
ffmpeg -f lavfi -i testsrc2=size=640x360:rate=24 -t 30 -an -c:v libvpx-vp9 test-output/paired.webm
```

## License

PulseDeck and Network Check are source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use, modify and share the software for noncommercial purposes under those terms. When sharing copies, include the license or [its official URL](https://polyformproject.org/licenses/noncommercial/1.0.0) and pass along any required notices. The license does not require you to publish your modifications.

The project license covers the original PulseDeck software. Third-party artwork, trademarks, dependencies and external services have separate terms. See [Third-party notices](THIRD_PARTY_NOTICES.md).

## Product artwork

The bundled product images come from [Autoblow](https://autoblow.com/). See the original images for [AI Ultra](https://autoblow.com/assets/renders/ultra.webp), [VacuGlide 2](https://autoblow.com/_astro/vacuglide_submenu_optimized.cxKdKLTc.webp) and [VacuPump](https://autoblow.com/_astro/vacupump_submenu_optimized.DB7FyzMJ.webp).
