# Local device control

**Proposal · 17 December 2026** · [Current cloud controls](../README.md#connecting-hardware)

The goal is to let someone open PulseDeck, pair a supported device on home Wi-Fi and use Manual Drive or a synchronized video with the internet disconnected. Today, the desktop interface and video are local. Live control still goes through Autoblow's servers.

**The first question for the AI Ultra is whether its firmware supports an authenticated local connection.** The next question is which commands and file formats that connection accepts. These questions have separate answers. A device could support local manual controls while still requiring the cloud to prepare scripts.

[What the current API reports](device-api.md) · [Example request and reply sequence](examples/ultra-playback.json)

## What a user would see

1. Choose **Simulation**, **Autoblow cloud** or **Local network** in device settings. No AI account or MCP server is required for any of these control paths.
2. In local mode, follow the device's pairing process. Confirm its identity, model, firmware and available controls before enabling Start.
3. Show only verified capabilities. A device with local manual controls alone should explain why video sync is unavailable.
4. Keep the selected connection visible throughout playback. A failed local connection must never cause an automatic upload to the cloud.
5. If contact is lost, show when the last reading arrived, flag an unconfirmed stop and keep the physical controls accessible. Reconnecting must never restart playback automatically.

## What we know today

| Model | Working baseline in PulseDeck | Local control evidence |
| --- | --- | --- |
| AI Ultra | Manual speed and travel, whole-script upload, play, pause and seek through the [cloud API](https://developers.autoblow.com/reference/http-api-v1-autoblow/). | No supported LAN interface or binary specification was found for the current Ultra in the reviewed developer materials. The manufacturer says a [timed streaming buffer](https://forum.autoblow.com/t/ultra-api-feature-request-appendable-timed-motion-buffer-for-live-video/527) would require firmware work. |
| VacuGlide 2 | Speed commands, stroke valve controls and synchronized playback through the [cloud API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/). | In the [December 2026 discussion](https://forum.autoblow.com/t/local-api-for-vacuglide/797), Autoblow described a local mode with automatic discovery via mDNS and an on-device WebSocket service. The company named Q2 2027 as a target for this model. Availability, final features and compatibility still need verification. |
| VacuPump | Manual pressure targets, measured pressure and timed exercises through the [cloud API](https://developers.autoblow.com/reference/http-api-v1-vacupump/). | The reviewed materials do not establish local support. Pressure control and release need independent verification even if the other devices gain a local interface. |

The VacuGlide announcement is model-specific. We have no confirmed release date for local control on existing AI Ultra or VacuPump hardware.

## Proposed architecture

```mermaid
flowchart TD
    UI[Dashboard, Manual Drive, Studio and Media Center] --> Core[Session timing, validation and stop handling]
    Core --> Select{Explicit connection choice}
    Select --> Sim[Simulator]
    Select --> Cloud[Existing HTTPS controller]
    Select --> LAN[Proposed local controller]
    Cloud --> Service[Autoblow service]
    Service --> Device[Device]
    LAN -->|Supported local protocol| Device
```

Keep [session validation](../src/engine.ts), [script preparation](../src/sync.ts), the [video clock](../src/useDeck.ts) and [live confirmation](../desktop/main.ts) shared. Put device communication behind a common interface. Use the existing [controller](../desktop/controller.ts) as the reference for behavior and failure handling.

**Preferred path.** The device advertises a local service and PulseDeck connects to it. A second possible design lets the device connect to a service hosted by PulseDeck on the PC. In that design the PC handles the local exchange in place of the cloud service. That option requires supported firmware settings for choosing and authenticating a local host. Either design needs a documented connection process. Knowing the local IP address alone cannot establish one.

### How synchronized playback could work

| What local firmware accepts | What PulseDeck would need to do | Open dependency |
| --- | --- | --- |
| A full funscript or other documented source format | Validate the plan, send it once and wait for a loaded, paused state. Start or seek using the video time. | Device-side conversion or a supported local library. This is the simplest fit for the existing player. |
| A device-specific binary file | Convert the validated plan on the PC and verify the device accepted the right file. | Manufacturer encoder or versioned specification, reference files, capacity limits and integrity checks. |
| A queue of timed points | Keep a short buffer filled against the video clock, discard old queued points on seek, and stop if the buffer runs out. | Firmware support for timestamped commands, queue acknowledgments, clock alignment and cancellation. |
| Manual speed or position commands only | Offer the confirmed manual features. Keep synchronized playback unavailable on this path. | Repeated untimed requests alone do not guarantee arrival at an exact video timestamp. |

The binary format matters only for the second path. Before investing in an encoder, establish which of these paths the firmware actually offers.

## Requirements derived from today's behavior

| Capability | Requirement for a local implementation | Evidence to collect |
| --- | --- | --- |
| Find and pair | Identify the correct device, verify authorization and support revocation. Reject unknown models or incompatible firmware. | Documented discovery process, pairing flow, firmware versions and capabilities. |
| Manual control | Keep each device's native units, validate requested settings against the user's limits, and distinguish requested values from measurements. | Command schema, ranges, precision, update rate and examples of accepted and rejected changes. |
| Load a plan | Confirm the script identity and ready state before starting. Prevent accidental replay of an old plan. | Supported input format, size and timing limits, load completion response and replacement rules. |
| Play, pause and seek | Keep video as the master clock. Confirm the active script and playback mode. Define how offsets affect reported time. | Clock units, timestamp reference, offset sign, pause semantics, seek support and loop behavior. |
| Observe state | Preserve separate fields for script time, commanded settings and any sensor readings. Show when data is stale. | State schema, event types, sampling cadence and error meanings. |
| Stop and release | Stop takes priority over pending updates. Confirm idle separately. For VacuPump, verify release independently from motor state. | Emergency controls, release sequence, acknowledgment semantics and behavior with the PC disconnected. |
| Failure and ownership | Reject stale replies, detect another controller changing state, preserve the user's limits, and never resume automatically. | Connection loss, command timeout, lost reply, duplicate message, client takeover and power-cycle behavior. |

### Verification plan

- **Now, with simulation.** Use the [sample exchange](examples/ultra-playback.json) to define the expected behavior of a local controller. Exercise unsuccessful uploads, wrong script references, late responses, cancelled starts, stale readings and stop during a pending command. The existing [controller tests](../tests/engine.test.mjs) and [pump tests](../tests/pump-drive.test.mjs) provide starting cases.
- **When a supported interface is available.** Check the model and firmware matrix. Pair on a home network without internet access. Verify that discovery, status and the supported controls work with no cloud requests. Confirm that unsupported features stay disabled.
- **Before enabling live use.** Test without body contact and keep the manufacturer's physical controls accessible. Verify manual limits, release, timer expiry and mode changes. Test pause, seek and end-of-file against a known timeline. Measure round-trip time separately from reported script drift. A physical timing claim requires independent physical feedback.
- **Before calling a model supported.** Record the tested firmware, capabilities, device-side behavior on connection loss and any deviations. If a stop cannot be confirmed, block the next start and display the appropriate physical intervention. A disconnected PC cannot guarantee a command was delivered.

## Questions for the manufacturer

1. Which existing AI Ultra hardware revisions can receive a supported local mode, and which firmware enables it?
2. How does a desktop client discover, pair with and disconnect from the device? Can it work with internet access disabled?
3. Can the Ultra accept a complete funscript locally? If it needs binary input, is a converter or versioned format guide with reference files available?
4. Is there a supported timed buffer? Which signals distinguish receipt, scheduling, playback progress and measured physical motion?
5. What happens when a controller disappears during a hold or a script? Which safeguards operate on the device itself?

**Decision for now.** Define and test the shared behavior with simulated devices. Keep the current cloud connection explicit. Enable each local feature only after the corresponding device interface and stop behavior have been verified. This proposal makes no changes to the installed app.
