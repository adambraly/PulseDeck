# PulseDeck

PulseDeck is a Windows desktop app for **Autoblow AI Ultra, VacuGlide 2, and VacuPump**. It pairs a local video with a timed script, provides an editor for standalone sessions, and lets you try the controls in simulation before connecting a device.

The app uses Electron, React, and TypeScript. Videos stay on your computer. Live playback sends the control script to the manufacturer's service through its [HTTP API](https://developers.autoblow.com/). PulseDeck is an independent project with no affiliation with the manufacturer.

**Device communication** · [What the API reports](docs/device-api.md) · [Example Ultra exchange](docs/examples/ultra-playback.json) · [Future local control design](docs/local-control.md)

## Device compatibility

| Model | Controls in PulseDeck | Official links |
| --- | --- | --- |
| **Autoblow AI Ultra** | Position scripts, live seeking, adjustable motor speed and travel range | [Wi-Fi setup](https://autoblowme.com/autoblow-ultra/online-setup) · [API](https://developers.autoblow.com/reference/http-api-v1-autoblow/) |
| **VacuGlide 2** | Speed control, timed scripts and live seeking. Absolute positioning is unavailable. | [Wi-Fi setup](https://autoblowme.com/vacuglide-2/online-setup) · [API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) |
| **VacuPump** | Direct vacuum control and optional timer. Timed pressure routines and video playback need sync support. Pause before seeking. | [Wi-Fi setup](https://autoblowme.com/vacupump/online-setup) · [API](https://developers.autoblow.com/reference/http-api-v1-vacupump/) · [Release controls](https://autoblowme.com/vacupump/emergency-release) |

**Hardware support is experimental.** Automated tests use simulated devices. Connect one model at a time and read [Connecting hardware](#connecting-hardware) before using live controls. See the [official website](https://autoblow.com/) and [developer portal](https://developers.autoblow.com/) for product information and integration guides.

## Getting started

For a source checkout, see [Building from source](#building-from-source). For the portable Windows x64 build (v1.5), open `PulseDeck.exe` and keep its application folder intact. The build is unsigned. It starts in simulation with a sample session, private mode on and no live connection. No assistant account or subscription is required.

## First run

1. Choose a Quick start card, or use Generator. The prompt field recognizes durations in minutes, a phase count, percentages, smooth / mixed / intervals, and breaks or no breaks. It runs locally using rules.
2. In Session studio you can change the title and cover, reorder phases and edit timing. Save to library before loading another draft. Import accepts .pulse.json projects, position funscripts or two-column CSV (integer milliseconds and position, no header). The importer accepts increasing millisecond timestamps, including intervals under 70 ms. It checks for malformed points and enforces file and device capacity limits.
3. Export a project to preserve the original timeline. Motion exports include the current limits. An exported motion file will be limited again if reimported. The studio graph shows phase intensity or the imported original positions. The animated dashboard artwork is decorative. The session preview shows calculated script values.
4. Media Center has its own playlist, position, offset and script selection. Dashboard and Studio never supply a script to a video. Browsing keeps playback going. Starting another mode requests a stop only after checking the new choice and obtaining any required confirmation. The new mode waits for a confirmed stop. If you cancel, current playback continues. Device choice and connection are shared. Media Center has its own motion settings. Playback history excludes video sessions and manual runs.
5. Settings controls the model, live connection, playback limits and local privacy. Private mode disables and clears history. It does not erase saved projects, favorites, preferences, exports, MCP drafts or vendor-side records.

## Dashboard

The top panel shows current or paused playback, the time and its controls. Use the three mode cards to open a screen. The highlighted mode owns playback. A compact status control stays visible when you browse elsewhere. Open Session controls for the standalone session settings and Manual Drive limits. Stop and Escape always address the running mode.

## Media Center

- Choose a video. PulseDeck checks for a file with the same base name in its local folder, for example Movie.mp4 and Movie.funscript. It also recognizes .csv and .pulse.json. An exact match wins. Otherwise the app can match a unique sibling after stripping common resolution, frame rate and trailing release tags. If several scripts match, choose one using Import script. You can select videos and matching scripts in one picker operation. Use Import script after selecting a video to pair a differently named file deliberately. A failed import clears the old pair. Playlist entries retain their own pairing and position until removed or the app closes.
- Video and script share a single timeline. Missing or incompatible scripts block playback. Duration differences up to 2% of the video length (maximum 5 seconds) are accepted automatically. PulseDeck recognizes a valid longer `metadata.duration` in seconds and respects quiet sections at both ends of a motion script. Matching lengths alone cannot establish that two files are the same edit.
- Motion files use original playback by default. This preserves source points for conversion by Autoblow, including high-density moves. The physical device may not reproduce every point. Dashboard speed, travel and session duration settings do not apply. Original motion can use full speed and travel. The live confirmation identifies this mode.
- Use Custom media limits under Sync timing to apply a separate speed and range. These preferences are remembered. The limited Ultra path simplifies short movements and caps speed during playback preparation. Original files are never rewritten. VacuPump always uses the pressure safeguards.
- **Fit to video** is available for timestamped motion files outside the normal tolerance and within 10% of the video length. Only use it when the start matches and the ending differs. It holds the last position through extra video time or trims the script at the video end. Earlier timestamps stay intact. Undo fit restores the original pairing. Files on disk remain unchanged. A different intro, edit or playback speed needs a matching script.
- **Seek** by dragging the timeline and releasing it. The Ultra and VacuGlide 2 receive one seek to the new video time. Playback continues during the drag. On release the video waits briefly for the device to acknowledge the seek. Pause before seeking with a VacuPump. Leave device offset at zero unless the same delay occurs throughout playback. Adjust it while paused. Positive values advance device timing. Offsets can persist on the device.
- **Fullscreen** opens with the expand button, a double-click on the video, or `F`. Use the same shortcut to return while playback continues. `Esc` stops playback and exits fullscreen. The Stop button stays visible when other controls fade.
- **Audio** starts unmuted at 60%. Mute and unmute restore your last nonzero volume. The setting follows you between clips until you close the app.
- Media Center plays local files you have permission to use. It does not accept livestream URLs. Some codecs are unavailable.

## Manual Drive

Set motor speed and, on Ultra, the movement area. The header shows control settings. The API does not report real-time motor position. Low, Middle, High and Full range select regions of the travel allowed by Session controls. VacuGlide 2 has speed control only.

**VacuPump** has its own manual controls. Choose a vacuum limit and target on the Manual Drive screen. Start hold requires confirmation on a connected device. The pump maintains the selected target until you release it. No session, script, or timer is required. Changes to the target apply automatically during a hold. The limit stays locked until the hold ends. If an older limit is between dial steps, the highest selectable target rounds down.

Use **Release & stop**, move the target to zero, or press Esc to end the hold. The app requests a zero target, checks for a measured vacuum within 1 kPa of ambient, then stops the motor and verifies the state. The [manufacturer’s manual stop command](https://developers.autoblow.com/reference/http-api-v1-vacupump/) alone closes the valves and retains vacuum. PulseDeck follows the [manufacturer’s release sequence](https://developers.autoblow.com/guides/autoblow-js-sdk/). A failure can leave vacuum in the receiver. Check the physical display and keep the [two physical release methods](https://autoblowme.com/vacupump/emergency-release) accessible. If you feel discomfort or release fails, use the emergency button or the quick-connect lever immediately.

Choose Start once. Changes to speed and travel then apply automatically. Fast edits are combined so the latest setting takes priority. Manual Drive continues while you browse. Stop, End run or starting another mode ends the run.

Run timer defaults to off. With no timer the clock shows elapsed time. For a countdown, enable the timer before starting and choose 1–300 seconds within the session limit. Changing speed or area does not reset it. The timer runs on the computer. Losing the network, power to the computer or the app can leave the motor running. Keep the independent physical power control accessible.

## VacuPump controls

The vacuum monitor shows the measured vacuum, the device target, the manual setting or highest scripted hold, and your vacuum limit. During simulation, only a preview target is shown and the measurement stays blank. Connected readings are requested once per second. Missing readings and readings at least three seconds old are marked unavailable. Network and firmware delays can affect updates. Check the device display directly.

- **Vacuum limit** is an upper bound. It starts at zero for new profiles. Setting it does not start the pump or change an existing hold.
- **Hold target** sets the vacuum requested for a particular phase. Edit it in Session studio. Choose Break to release vacuum. A target above your limit blocks playback. The confirmation shows the highest hold and your limit before a live start.
- **Dial scale** uses the [device range](https://autoblow.com/product/vacupump/) of 0–17 inHg in 0.5 inHg steps. The green (0–6), yellow (6.5–10) and red (10.5–17) bands reflect the reported dial colors. These colors do not establish safe pressure levels.
- **Existing projects** retain their exact kPa values even between dial steps. The display rounds these values to two decimal places. Editing a target or limit uses dial steps. A saved value of 5 kPa reads 1.48 inHg. The device API uses signed kPa, with vacuum below ambient sent as negative. Conversion uses the [NIST conventional unit](https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b8) of 3.386389 kPa per inHg.
- Session studio and Media Center use the [VacuPump sync script API](https://developers.autoblow.com/reference/http-api-v1-vacupump/). Its timing and physical response can differ from the pump’s manual mode.

## Connecting hardware

The physical adapters are experimental. All development tests used mocked or simulated devices. Device timing, operating modes, button behavior, calibration, physical stopping and release have not been verified on real hardware.

- Check the manufacturer's instructions and verify an independent physical stop without body contact before any use. Keep power or the physical release immediately accessible. Never rely on a software stop or an assistant for emergency control.
- Connect one supported model at a time. Close other controllers. In Settings select your model, place it online, then enter its device token directly. Check the model, firmware and status. Connecting does not start a session. Review your limits, try a short manual interval without body contact and verify pause, stop, fault handling and independent physical controls. No automatic restart.
- The app uses Autoblow's cloud HTTP V1 API. It authenticates with a device token, discovers the regional service, checks state and asks for explicit confirmation before live operation. Session playback uploads a finite script and disables looping. Manual Drive uses native motor controls. Playback can continue if the network, computer or app fails. Check the device directly after a failure. If a stop is unconfirmed, use the independent physical control immediately.
- Esc or the Stop button requests a stop. Space toggles playback when focus is clear. Ctrl + Shift + Space requests a global stop while connected if registration succeeded. Check Settings for availability. Pause when changing playback limits. While a device is online, hardware buttons may rely on the event stream. Where supported, pause, mode and speed-down events are mapped to stop. A disconnected event stream cannot relay button presses.
- Ultra uses position scripts. In limited mode, its adjustable range and speed limit constrain script points. Speed is relative to the documented maximum script rate, not a physical guarantee. Initial positioning, seeking, firmware behavior and network latency can differ from the preview. Watch the reported motor temperature in Settings.
- VacuGlide 2 follows speed. With limits on, low rate segments below the documented stall region become stationary intervals. It does not support absolute position control.
- VacuPump uses native manual commands for direct holds. Scripted sessions require sync-capable firmware. The default vacuum limit is zero. Software limits do not provide medical guidance. Some device modes retain vacuum when stopped. Check actual pressure and both physical release methods. Never use the software as an emergency release.
- Older models and simultaneous multi-device control are outside this build.

## Personal data

Settings, sessions and optional history are stored in pulse.sqlite in the Windows application data folder. The device credential is held in memory for the connection. Remember token is optional and uses Electron safeStorage with Windows user encryption. Use Forget token to remove the saved credential. This does not revoke the token at Autoblow. Never put a real token into an AI prompt, project, ticket or screenshot. The app does not upload local videos or run analytics.

Autoblow can log cloud commands. Uploaded scripts are retained by the service for nine days. Server-sent button events require the vendor's token-bearing event URL. The app keeps this URL in its main process. Private mode only affects local history.

## Optional MCP planner

Generator → MCP drafts shows the exact JSON configuration for this copy of the app. A compatible desktop client and Node.js 22.12 or newer are needed only for this optional feature. Use the displayed command and argument with a local stdio MCP client of your choice. If you move the app, update its path. No client is configured automatically.

The planner provides the draft_session tool. It can generate a timed draft or accept explicit motion phases. It writes .pulse.json files under %APPDATA%\PulseDeck\Drafts. Open MCP drafts and refresh, then select a draft to review. Delete unwanted drafts from that folder. The planner has no device interface, network calls, credential access or playback tools. Your chosen AI client may process its own conversation externally. PulseDeck does not connect an assistant to Autoblow's hosted MCP service.

## Building from source

Use Windows x64 and Node.js 24. Run these commands from the repository root.

```powershell
npm ci
npm start
```

If Electron needs its runtime downloaded, run `node node_modules/electron/install.js` once.

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Check the desktop and renderer code. |
| `npm test` | Run the timing, device simulation and planner tests. |
| `npm run smoke` | Exercise the desktop interface with a temporary profile and simulated hardware. |
| `npm run package` | Test and assemble the portable app in `release/PulseDeck`. |
| `node tests/smoke.cjs --packaged` | Exercise the packaged executable. |

To include playback tests, create a three-second silent test clip with FFmpeg before running the interface checks.

```powershell
New-Item -ItemType Directory -Force test-output
ffmpeg -f lavfi -i testsrc2=size=640x360:rate=24 -t 3 -an -c:v libvpx-vp9 test-output/clip.webm
```

## Further reading

- [Manufacturer developer documentation](https://developers.autoblow.com/)
- [Manufacturer MCP guide](https://developers.autoblow.com/guides/mcp/)
- [Manufacturer privacy policy](https://autoblow.com/privacy/)

## Product artwork

Official product images from [Autoblow](https://autoblow.com/), bundled locally for this personal build. [Ultra](https://autoblow.com/assets/renders/ultra.webp), [VacuGlide 2](https://autoblow.com/_astro/vacuglide_submenu_optimized.cxKdKLTc.webp), [VacuPump](https://autoblow.com/_astro/vacupump_submenu_optimized.DB7FyzMJ.webp).
