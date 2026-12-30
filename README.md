# PulseDeck

**PulseDeck** is a Windows desktop app for **Autoblow AI Ultra**, **VacuGlide 2** and **VacuPump**. Control a device directly, design a timed session or sync a local video with a script. [Paired Mode](#paired-mode) lets you use AI Ultra and VacuGlide 2 together.

**Try it in simulation without a device or token.** Live control uses Autoblow’s cloud API and requires internet access. Your [videos stay on your PC](#personal-data).

[Get started](#getting-started) · [Devices](#device-compatibility) · [Paired Mode](#paired-mode) · [Media Center](#media-center) · [Screenshots](#screenshots) · [User guide](docs/user-guide.md) · [Build](#building-from-source)

[![Dashboard with an AI Ultra session, playback controls and starter sessions](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png)

## Getting started

**From GitHub** — On Windows x64, install Node.js 24. Clone the repository or extract the ZIP from **Code → Download ZIP**. Run these commands in PowerShell from the folder containing `package.json`.

```powershell
npm ci
npm start
```

**With a portable build** — Keep the whole folder together and open `PulseDeck.exe`. The portable build is unsigned. To make one yourself, see [Building from source](#building-from-source).

### Try a session in simulation

1. On a fresh profile, the **Dashboard** opens with AI Ultra in **Simulation**. Choose **Play session** to preview the three-minute **Travel sequence**.
2. Choose **Edit session** to see its five phases in **Session Studio**. Watch the active phase change as the playhead moves.
3. Stop the preview, adjust a phase and choose **Save to library** to keep your version.

Switch models in **Settings** to see how the controls change. To try two devices, select **Pair two devices → Try in simulation**, then **Simulate both** in Manual Drive.

## Device compatibility

| Model | Controls | Playback | Manufacturer guides |
| --- | --- | --- | --- |
| **AI Ultra** | Speed and travel range | Position scripts, Autopilot and live seeking | [Wi-Fi](https://autoblowme.com/autoblow-ultra/online-setup) · [API](https://developers.autoblow.com/reference/http-api-v1-autoblow/) |
| **VacuGlide 2** | Motor speed and [stroke valves](#vacuglide-stroke-limits) | Speed scripts, Autopilot and live seeking | [Wi-Fi](https://autoblowme.com/vacuglide-2/online-setup) · [API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) |
| **VacuPump** | [Vacuum target, holds and release](docs/user-guide.md#vacupump-controls) | Pressure projects require sync-capable firmware. Pause before seeking. | [Wi-Fi](https://autoblowme.com/vacupump/online-setup) · [API](https://developers.autoblow.com/reference/http-api-v1-vacupump/) · [Emergency release](https://autoblowme.com/vacupump/emergency-release) |

## Safety disclaimer

> [!WARNING]
> **For adults 18 and older.** Powered devices can cause injury. A network, app or computer failure can leave a motor running or a valve open. Test each physical stop and vacuum release without body contact before live use. Keep the controls within reach.
>
> **If you feel discomfort, notice unexpected movement or cannot confirm a stop, use the physical controls immediately and release any vacuum.** For VacuPump, learn [both emergency release methods](https://autoblowme.com/vacupump/emergency-release). Never wait for a software response.

Follow the manufacturer’s instructions for your model and accessories. App limits, dial colors and previews cannot establish a safe speed, vacuum level or session length. PulseDeck is provided as is, without warranty. Use it at your own risk.

## Connecting hardware

1. Close other controllers and enable online mode on the device. The [Wi-Fi guides](#device-compatibility) cover setup for each model.
2. In **Settings**, select the device, enter its token and choose **Connect**. If you see **Token saved**, choose **Connect with saved token**. Connecting leaves the motor idle.
3. Check the model, firmware, connection status and limits. Review the first live start confirmation and test a short run without body contact. Verify the stop and any release on the device itself.

You can browse without interrupting playback. Check the device menu beside **Stop** for connection status or return to the [Dashboard](docs/user-guide.md#dashboard) to see what’s running. See the [guide to live controls and shortcuts](docs/user-guide.md#live-controls) for button behavior and confirmation settings.

### VacuGlide stroke limits

In **Settings → VacuGlide stroke limits**, set the rolling Stroke + and Stroke − limits for standalone VacuGlide playback. Manual Drive, manual Autopilot presses and paired sessions leave the solo count and open time unchanged. You can change Autopilot pulse frequency, direction and length during playback. If PulseDeck cannot confirm a valve command, select **Review reset** to find the recovery controls. [See the limits and reset steps](docs/user-guide.md#vacuglide-stroke-limits).

## Choosing a mode

### Manual Drive

Adjust speed and travel on Ultra, speed and [valves on Glide](docs/user-guide.md#vacuglide-2-controls), or a vacuum target on VacuPump. Changes apply as you move the controls. The [run timer](docs/user-guide.md#manual-drive) is optional.

### Autopilot

On Ultra, Glide or the pair, preview one of 12 starting patterns or choose **Random**. Autopilot begins with that pattern and shuffles through the rest before repeating the set. **Hide preview** keeps the timer and controls visible. Save your [Autopilot settings](docs/user-guide.md#autopilot) in **Profiles**.

In [paired Autopilot](docs/user-guide.md#glide-pulses-and-paired-coordination), set each motor’s speed range independently. **Follow** moves both speeds together. **Inverse** slows Glide as Ultra speeds up. **Staggered** puts Glide one step behind. **Independent** varies Glide separately. **Dynamic** switches between these approaches. Optional valve pulses run on their own timer.

### Generator and starter sessions

Pick a starter in **Library** or describe a session in **Generator**. This AI Ultra example alternates between two parts of the travel range over five minutes.

> 5 min, 6 phases, smooth, alternate low and high, 60%, no breaks

Choose **Generate** to review the draft. With the default 40% speed limit, `60%` allows up to 24% of full script speed. Quick Prompt works locally without an AI account. Open **What can I type?** for [supported phrases](docs/quick-prompt-words.md). VacuPump uses a hold and release interval builder.

### Session Studio and Library

Choose **Open in studio** to edit phases, timing and device settings. **Save to library** keeps the project across restarts. To [export an editable project](docs/user-guide.md#file-formats), use `.pulse.json` for one device or `.pair.pulse.json` for a pair.

## Paired Mode

**Live paired playback is experimental.** Review the [accessory and hardware checks](docs/paired-devices.md#before-a-live-run) first. Commands reach the devices separately. Always check each device after **Stop both**.

To connect AI Ultra and VacuGlide 2, open **Settings → Pair two devices**. Enter any missing tokens and choose **Connect pair**. Connecting leaves both motors idle. VacuPump runs on its own.

| Manual Drive | Session Studio |
| --- | --- |
| [![Paired Manual Drive with two speed controls, Ultra travel and VacuGlide stroke buttons](docs/screenshots/paired-drive.png)](docs/screenshots/paired-drive.png) | [![Paired Session Studio with a shared playhead and two motor tracks](docs/screenshots/paired-studio.png)](docs/screenshots/paired-studio.png) |

Use **Manual Drive** to adjust the devices independently and [rate the pairing](docs/paired-devices.md#personal-ratings), or [Autopilot](#autopilot) to coordinate their speeds. Choose **Stop both** before disconnecting the pair in Settings.

### Planning a paired session

1. In **Generator**, select **Every third stroke** and choose **Generate**.
2. Review both tracks in **Full session**. Choose **8 seconds** to inspect individual valve requests at the playhead.
3. Choose **Open in studio** to adjust timing. **Play simulation** previews the tracks without moving either motor, even when connected.

### Playing a paired session

In Studio, choose **Start both devices**. Keep PulseDeck open to send valve requests. Choose **Pause both** before seeking. If playback stops unexpectedly, expand **Timing check** to see the latest replies. The [paired playback guide](docs/paired-devices.md#live-session-studio) explains recovery, skipped requests and stop conditions.

## Media Center

1. Use **Add videos** to open a local video and its script. Matching names such as `Movie.mp4` and `Movie.funscript` work best. Each video has its own script and playback position.
2. Check the filename, duration and limits. **Original motion**, the default for motion files, allows full script speed and travel regardless of Dashboard limits. Choose **Sync timing → Custom media limits** to set separate limits. VacuPump keeps its pressure safeguards.
3. Choose **Play synced** in simulation or **Start device** for one connected device. Press `F` for fullscreen. `Esc` exits fullscreen and leaves playback running. Choose **Stop** to end playback.

### Paired video controls

Choose **Start Ultra** to sync Ultra to the video. Glide stays idle until you select **Start Glide** beside the player. In fullscreen, hover over **VacuGlide 2** to expand the panel, then drag or pin it. **Stop Glide** leaves the video running. Pausing or ending the video requests both stops. Resuming starts only Ultra.

[Match a script](docs/user-guide.md#media-center) · [Troubleshoot timing](docs/user-guide.md#when-the-timing-feels-wrong) · [Fullscreen controls](docs/user-guide.md#paired-video-controls)

## Screenshots

These examples use simulation and a silent test video. Select any image for a larger view.

| AI Ultra Autopilot | Paired Autopilot |
| --- | --- |
| [![Autopilot starting pattern menu with a speed graph and travel band for Swell and fade](docs/screenshots/autopilot.png)](docs/screenshots/autopilot.png) | [![Paired Autopilot simulation with independent speed tracks and Dynamic coordination](docs/screenshots/paired-autopilot.png)](docs/screenshots/paired-autopilot.png) |
| **VacuPump intervals** | **Paired Media Center** |
| [![VacuPump hold and release cycle settings](docs/screenshots/pump-intervals.png)](docs/screenshots/pump-intervals.png) | [![Paired Media Center with a silent test video and independent Glide speed and stroke controls](docs/screenshots/paired-media.png)](docs/screenshots/paired-media.png) |

## Personal data

- **On your PC** — Videos, projects, preferences and pairing ratings stay local. **Private mode** is on by default. It clears and disables local playback history. Saved projects and optional diagnostic files remain.
- **Device tokens** — **Remember token** saves a copy encrypted for your Windows account. **Forget token** removes that copy. Keep tokens out of prompts, screenshots, project files and issues.
- **At Autoblow** — Live commands go through the manufacturer’s service, even on the same Wi-Fi network. Autoblow can log commands. Its nine-day retention period applies to [uploaded scripts](https://developers.autoblow.com/guides/mcp/). [VacuPump script tokens](https://developers.autoblow.com/reference/http-api-v1-vacupump/) also expire after nine days. Saved PulseDeck projects stay on your PC until you remove them. [Manufacturer privacy policy](https://autoblow.com/privacy/)

### Automatic Network Check

To investigate timing delays, enable **Paired timing logs** and **Automatic Network Check** under **Settings → Playback & privacy**. Both are off by default. When enabled, PulseDeck keeps reports for the last five live paired runs, even in private mode. The helper compares device replies with response times from your router, Cloudflare and Autoblow. It leaves playback limits unchanged.

[Read a timing log](docs/paired-devices.md#full-session-timing-logs) · [Interpret a network report](tools/NetworkCheck/README.md) · [Latency investigation](https://github.com/adambraly/PulseDeck/issues/1)

## Optional MCP planner

To draft AI Ultra or VacuGlide 2 sessions with an external assistant, open **Generator → MCP drafts** and follow the [planner setup](docs/user-guide.md#optional-mcp-planner). The local Model Context Protocol (MCP) planner writes drafts for review. It has no device controls or token access.

## Building from source

Start with the [Windows setup](#getting-started). If Electron’s runtime is missing, run `node node_modules/electron/install.js` once. The version in [package.json](package.json) also appears in the app and the executable’s Windows file properties.

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Check the desktop and renderer code. |
| `npm test` | Run the automated tests with simulated devices. |
| `npm run smoke` | Exercise the desktop interface in a temporary profile. |
| `npm run package` | Typecheck, test and package the app with Network Check in `release/PulseDeck`. |

Packaging requires the **.NET 10 SDK**. The Network Check helper needs the **x64 .NET 10 Desktop Runtime** on the target PC. PulseDeck can run without the helper.

<details>
<summary>Test the packaged app and video playback</summary>

Run `node tests/smoke.cjs --packaged` to check the executable. To include video tests, create these silent clips with FFmpeg first.

```powershell
New-Item -ItemType Directory -Force test-output
ffmpeg -f lavfi -i testsrc2=size=640x360:rate=24 -t 3 -an -c:v libvpx-vp9 test-output/clip.webm
ffmpeg -f lavfi -i testsrc2=size=640x360:rate=24 -t 30 -an -c:v libvpx-vp9 test-output/paired.webm
```

Append a flag to the packaged test command to check a specific feature.

| Flag | Coverage |
| --- | --- |
| `--paired` | Paired controls and projects, plus fullscreen playback when `paired.webm` is present |
| `--paired --network` | Simulated devices with real network checks and reports |
| `--autopilot` / `--glide-pilot` | Single Ultra / VacuGlide and paired Autopilot, including stroke limits |
| `--live` / `--tokens` | Simulated confirmations and hardware buttons / saved credentials |
| `--words` / `--guide` | Prompt interpretation / vocabulary help |
| `--timeline` / `--sweep` | Studio timeline / single-device screens |

To use Network Check with `npm start`, first run `dotnet publish tools/NetworkCheck -c Release -o release/PulseDeck`.

</details>

[What the device API reports](docs/device-api.md) · [Example Ultra exchange](docs/examples/ultra-playback.json) · [Proposed local control design](docs/local-control.md)

## Acknowledgment

Thanks to the **Autoblow development team** for publishing the device API and documentation that make PulseDeck possible. PulseDeck is an independent project with no affiliation or endorsement from Autoblow.

[Autoblow website](https://autoblow.com/) · [Developer documentation](https://developers.autoblow.com/) · [Community forum](https://forum.autoblow.com/)

## License

PulseDeck and Network Check are source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use, modify and share the software for noncommercial purposes under those terms. When sharing copies, include the license or [its official URL](https://polyformproject.org/licenses/noncommercial/1.0.0) and pass along any required notices. The license does not require you to publish your modifications.

The project license covers the original PulseDeck software. Third-party artwork, trademarks, dependencies and external services have separate terms. See [Third-party notices](THIRD_PARTY_NOTICES.md).

### Product artwork

The bundled product images come from [Autoblow](https://autoblow.com/). See the original images for [AI Ultra](https://autoblow.com/assets/renders/ultra.webp), [VacuGlide 2](https://autoblow.com/_astro/vacuglide_submenu_optimized.cxKdKLTc.webp) and [VacuPump](https://autoblow.com/_astro/vacupump_submenu_optimized.DB7FyzMJ.webp).
