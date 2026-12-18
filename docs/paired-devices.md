# Paired Mode for AI Ultra and VacuGlide 2

[Back to PulseDeck](../README.md#paired-mode)

Choose **Settings → Pair two devices** with AI Ultra or VacuGlide 2 selected. Use **Manual Drive** to control two devices together or **Timing preview** to check a proposed pattern. You can try both screens without credentials. With both devices disconnected, choose **Try in simulation** and then **Simulate both**. After stopping, choose **Settings → Back to one device** to leave paired simulation.

[![Both devices in Manual Drive](screenshots/paired-drive.png)](screenshots/paired-drive.png)

## Before a live run

- Check the accessory against Autoblow’s [Ultra screw-on vacuum cap](https://autoblow.com/product/vacuum-cap-for-vacuglide-stroking) and [cap guide](https://autoblowme.com/vacuglide-2/vacuum-cap). The universal cap can obstruct travel inside the powered Ultra.
- Review each model’s speed limit and the Ultra travel range before connecting. Verify each physical stop without body contact. Keep both power controls within reach and close other controllers.
- Enable online mode on both devices. Stop any active run first. VacuPump must be disconnected. Only the Ultra and VacuGlide 2 can be paired.

## Connect, adjust and stop

1. Open **Settings** directly or choose **Manage connections** beside **Stop**. Select AI Ultra or VacuGlide 2, then choose **Pair two devices**. An idle connection to either model can stay open while you add the other.
2. Check each card for a saved token and enter any missing tokens. **Remember new tokens** is optional and uses Windows encryption after both devices pass connection checks. Existing tokens can be replaced in single-device Settings. Choose **Connect pair** to open Manual Drive with both motors idle.
3. Select the two speeds independently. For Ultra travel, drag the endpoints or choose **Low**, **Middle**, **High** or **Full** within the permitted range. **Shared timer** starts off. Its maximum is the shorter of five minutes and the two session limits.
4. Choose **Start both**. PulseDeck checks both button feeds, idle states and closed VacuGlide valves before sending the two commands. The first paired start needs its own approval. An approval for one device cannot authorize a pair.
5. Adjust either motor while running. Changes apply automatically. Hold **Stroke −** or **Stroke +** to request a valve opening. Releasing the button, leaving the controls or losing focus requests closure. The speed controls remain locked during a hold. Dashboard shows both requested speeds and the selected travel range.
6. Choose **Stop both** or press `Esc`. Wait for confirmation before choosing **Settings → Disconnect pair**. Browsing other screens leaves the motors running. Single-device playback becomes available again after disconnecting.

### If either connection fails

A supported pause, mode or speed-down button event on either device requests both stops. Pressing the button again cannot restart the pair. A failed start or adjustment, loss of a button feed, expiry of the shared timer or a PC lock also triggers a stop request. Each device receives its own request so one slow reply cannot hold up the other. PulseDeck checks both motor states and requests closed valves on VacuGlide.

**If a stop is unconfirmed, use the physical controls immediately.** A connection failure can leave a motor running or a valve open. The warning identifies the affected device and blocks a new start. **Retry stop** requests another check and stop attempt. A software timer needs a working computer and network.

## Reading Timing preview

Try **Top and bottom** or enter a description such as

> Ultra speed 50%, travel 80–100%, Glide speed 15%, increase suction at the top, decrease suction at the bottom

The chart shows four planned cycles with separate rows for Ultra travel, VacuGlide motor speed and each valve. Editing this prompt never changes Manual Drive or sends a command.

| Phrase | Interpretation |
| --- | --- |
| `Ultra speed 50%` or `50% speed` | A target of 50% of full Ultra script speed. The chart flags targets above the configured ceiling. |
| `Glide speed 15%` | Independent VacuGlide motor target. The chart flags a missing value. |
| `top end` or `upper band` | Travel from 80 to 100. A custom range such as `travel 20–80%` sets absolute endpoints. |
| `at the top` and `at the bottom` | The upper and lower turning points. In the example these are 100 and 80. |
| `at the base` | Absolute position 0. A range starting at 80 never reaches it. |
| `increase suction` or `decrease suction` | A proposed Stroke − or Stroke + request, respectively. Each marker represents 300 ms. |

The [manufacturer’s script timing guide](https://developers.autoblow.com/guides/mcp/) gives 400 position units per second at full Ultra script speed. At 50%, moving 20 units takes about 100 ms in the nominal model. A 300 ms valve pulse would still be open when the next two cues arrive. **Wide travel** shows how slower, longer movements change the spacing. A diagram with enough space still cannot predict network latency or mechanical delay.

## What the app can verify

The [Ultra API](https://developers.autoblow.com/reference/http-api-v1-autoblow/) reports the oscillator settings and script time. The [VacuGlide API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) reports motor speed and valve states. Neither supplies the physical measurements needed to verify the Ultra’s position and the pressure at that position. Starts and stops use separate network commands and may occur at different times.

Live paired control covers manual adjustments only. Studio projects, Media Center playback and automatic valve schedules are single-device features. A future paired project would need separate motor tracks, a shared timeline, limits on valve requests and measured timing margins for both devices. Automated tests simulate both connections. Physical synchronization has not been verified.
