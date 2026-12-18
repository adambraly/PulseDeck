# Quick Prompt vocabulary

In **Generator**, choose **What can I type?** to search the guide. Type a pattern, add optional timing and speed limits, then choose **Generate**. Review the interpretation and open **Session Studio** to check the phases. Generating a draft does not start playback.

Autoblow AI Ultra and VacuGlide 2 share the motor vocabulary below. Ultra adds travel and timed holds. VacuGlide adds valve instructions. VacuPump has its own pressure editor.

## Try a complete prompt

- `5 minute edging routine, no breaks, min speed 50%, finish strong` builds and eases repeatedly, then reserves the last 30 seconds for the finish. Choose a minimum below your saved ceiling so there is room to vary speed.
- `10 minutes, progressively faster with occasional random slowdowns and a 45 second finisher` raises the target in steps with brief dips. The final 45 seconds are part of the ten minutes.
- `8 minutes, double pulse, shorter recoveries, keep going` repeats paired speed pulses with progressively less time between pairs.
- On AI Ultra, `5 minutes, drift, travel 25–65%, 15–35% speed, finale` keeps the final target at 35% within the same travel range. Choose values inside your settings.
- On VacuGlide 2, `5 minutes, heartbeat, motor only` keeps both valves closed. To schedule valve openings explicitly, try `5 minutes, plateau, alternate Stroke − ×2 and Stroke + ×1, no breaks`.

## How the words combine

Choose **one main pattern**. Add a pace, speed limits, break preferences, either or both modifiers, and an optional ending. Words such as “routine” and “session” are optional. The local parser uses the same rules for every phrase in each group. A fresh variation can change phase lengths, region choices and the timing of speed dips. Saved projects keep the generated phase settings.

- **Speed**. `60%` means 60% of the current speed limit. `speed 60%` sets a fixed script target. Use `min speed 20%, max speed 35%` for a variable target. A fixed speed conflicts with patterns that require speed changes. Explicit numbers take priority over pace words.
- **Travel**. `full range` uses your allowed travel. `high travel`, `middle`, `alternate low and high` or a numeric range narrow or alternate the movement area. A finisher follows the selected fixed region or next alternating region. With varied or random travel the ending uses the full allowed interval.
- **Recovery**. Countdown uses slower motion by default. Add `with breaks` for progressively shorter stops. Fixed timed holds such as `10 second holds every 2 phases` cannot also count down. In Studio, remove a slowdown or recovery from an individual phase if needed.
- **Ending**. A finisher runs at the saved ceiling unless the prompt sets a lower speed target, percentage of the limit or pace. Its default duration is 10% of the requested time. You can specify a length such as `45 second finisher` or `finish strong for the last 30 seconds`. It uses one extra steady phase inside the total duration, with no breaks or valve pulses. With a 100% ceiling and 0–100% travel, an unrestricted Ultra finisher targets 100% across the full range.
- **Review**. Targets describe the generated script. Short movements or region changes can reduce the achieved speed. Prompts cannot change device settings. Resolve unknown words or conflicting limits before using a draft.

## Patterns

### Edging

Repeat a build and a slowdown across pairs of moving phases. Slowdowns keep moving. Ask for breaks to add stops.

Also recognizes `edge`, `edge play`, `keep me on edge`, `keep me on the edge`, `build up then back off`, `build up and ease off`, `build then ease off`, `build up then ease off`, `edging cycles`, `build and back off`, `build up and back off`, `build and ease off`, `build and retreat`, `push and pull`, `repeated builds`, `edge training`, `edge control`, `brink`, `on the edge`, `edging style`, `edging mode`, `denial`, `tease and denial`, `edging training`, `edger`, `edging practice`.

### Roller coaster

Climb toward one peak around the middle, then ease back down in steps.

Also recognizes `rollercoaster`, `pyramid`, `climb and descend`, `build then fade`, `one long build`, `rise and fall`, `ramp up then down`, `build up then slow down`.

### Tease

Repeat builds and slowdowns. Each build reaches its peak earlier, leaving more time to ease back.

Also recognizes `teasing`, `tease me`, `keep backing off`, `back off sooner each time`, `back off earlier each time`, `ease off sooner each time`, `repeated buildups`, `repeated build ups`, `shorter builds`, `shorter buildups`, `build up and back off sooner each time`, `build and back off sooner each time`, `build up then back off sooner`, `pull back earlier each time`.

### Plateau

Build speed once, maintain the peak through the middle and ease off at the end.

Also recognizes `build and maintain`, `build up and maintain`, `build and hold`, `build up and hold`, `ramp up and hold`, `ramp up then hold`, `build then hold`, `hold the pace`, `hold that pace`, `sustain`, `sustained`, `sustain the pace`, `maintain the pace`, `build up and hold the pace`, `build up then hold`, `build and stay there`, `speed up and stay there`, `build up and stay there`, `ramp up and stay there`, `build and maintain speed`.

### Heartbeat

Repeat two quick speed pulses followed by slower motion.

Also recognizes `heart beat`, `heartbeat rhythm`, `like a heartbeat`, `heartbeat pattern`, `double pulse`, `double pulses`, `double beat`, `double beats`, `double tap`, `2 quick pulses`, `2 beats`, `double time pulses`, `paired pulses`, `paired beats`, `double-pulse`, `double-beat`, `2 quick beats`, `2 fast pulses`.

### Drift

Vary speed in long, smooth waves with a changing rhythm.

Also recognizes `drifting`, `gradual changes`, `smooth gradual changes`, `gradual speed changes`, `slowly vary`, `slowly vary speed`, `slowly vary the speed`, `vary speed slowly`, `smooth variations`, `smooth speed changes`, `slow changes`, `smooth and unpredictable`, `unpredictable but smooth`, `smooth but unpredictable`, `change speed slowly`, `gentle variations`, `smooth random changes`, `vary gradually`, `let it drift`.

### Smooth

Use smooth speed waves between the opening build and final slowdown.

Also recognizes `gentle`, `waves`, `wave`, `wavy`, `flowing`, `fluid`, `rolling`, `sensual`, `tantalizing`, `tantalising`, `playful`, `relaxing`, `soothing`, `sinusoidal`, `sine wave`, `ebb and flow`, `undulating`, `swell`, `smoothly`, `soft`, `silky`, `hypnotic`, `flow`, `rolling waves`, `gooning`, `goon`, `relaxation`.

### Intervals

Switch between faster and slower motion within the middle phases. This changes speed only.

Also recognizes `interval`, `bursts`, `burst`, `in bursts`, `pulsing`, `pulsating`, `pulsed`, `surges`, `surging`, `sprints`, `fast and slow`, `slow and fast`, `speed intervals`, `speed pulses`, `switch speeds`, `alternating speeds`, `rhythmic`, `rhythm`, `staccato`.

### Mixed

Mix waves, pulses, builds and steady movement. Generate a variation for another mix.

Also recognizes `mix it up`, `variety`, `unpredictable`, `surprises`, `chaotic`, `varied speed`, `varied speeds`, `random speeds`, `random speed`, `random pattern`, `randomized speed`, `shuffle speed`, `freestyle`, `spontaneous`, `different speeds`, `random mix`, `mix up the speed`, `change it up`, `vary the speed`.

### Steady

Keep one speed during movement. Add “no breaks” for uninterrupted motion.

Also recognizes `constant`, `consistent`, `even pace`, `uniform`, `fixed pace`, `cruise`, `cruising`, `same speed`, `constant pace`, `steady pace`, `steady speed`, `endurance`, `marathon`, `stamina`, `constant speed`, `locked speed`, `even speed`, `unchanging`.

### Staircase

Start lower and raise the speed target in steps across moving phases.

Also recognizes `steps`, `speed staircase`, `step by step`, `build up gradually`, `gradually build up`, `get faster over time`, `speed up over time`, `slowly increase speed`, `stair step`, `stair steps`, `step it up`, `step up`, `step up the speed`, `gradually increase`, `progressively faster`, `get progressively faster`, `gradually get faster`, `go faster in steps`, `faster and faster`, `keep getting faster`, `speed up in steps`, `increase speed in steps`, `increase speed step by step`, `ramp up`, `gradual acceleration`, `build up`, `slow burn`, `slow build`, `warm up`, `warmup`, `gradual build`, `progressive`, `crescendo`, `accelerate`, `rise`, `speed up gradually`, `gradually speed up`, `start slow and build up`, `build speed`, `get faster`, `gradually increase speed`, `increase speed gradually`, `start slow and get faster`, `slow to fast`.

### Slow down

Start higher and lower the speed target in steps across moving phases.

Also recognizes `ramp down`, `cool down`, `cooldown`, `wind down`, `decelerate`, `fall`, `fade out`, `taper off`, `ease out`, `recovery`, `ease down`, `gradually slow down`, `slow down gradually`, `gradually reduce speed`, `decrease speed gradually`, `get slower`, `fast to slow`.

## Modifiers

### Countdown

Shorten each recovery as the session progresses. Without scheduled breaks, recovery means slower motion.

Also recognizes `count down`, `shorter rests`, `shorter breaks`, `shorter pauses`, `shorter recovery`, `shorter recoveries`, `decreasing recovery`, `decreasing rest`, `progressively shorter breaks`, `progressively shorter rests`, `progressively shorter recovery`, `progressively shorter recoveries`, `less recovery each time`, `less rest each time`, `shorten the breaks`, `shorten the rests`, `shorten the recovery`, `shorten recovery`, `less time to recover`, `shorter breaks each time`, `shorter rests each time`, `shorter recovery each time`.

### Random slowdowns

Add brief speed dips without stopping. Generate a variation to move the dips.

Also recognizes `random slowdown`, `occasional random slowdowns`, `occasional slowdowns`, `unexpected slowdowns`, `surprise slowdowns`, `random dips`, `occasional dips`, `random speed dips`, `surprise me`, `occasionally back off`, `back off occasionally`, `randomly slow down`, `slow down randomly`, `slow down occasionally`, `occasionally slow down`, `sometimes slow down`, `slow down every now and then`, `brief slowdowns`, `randomly back off`, `slow down once in a while`.

## Ending

### Finisher

Reserve a continuous final phase at the allowed peak. Specify a duration or use the last 10%.

Also recognizes `finale`, `finish strong`, `finish hard`, `strong finish`, `intense finish`, `big finish`, `strong ending`, `intense ending`, `end strong`, `end on a high`, `end at max speed`, `finish at max speed`, `finish at full speed`, `end at full speed`, `full speed finish`, `go all out at the end`, `go all out to finish`, `go all out for the finish`, `finish it strong`, `finish it off strong`, `end it strong`, `go out strong`, `powerful finish`, `finish at maximum speed`, `end at maximum speed`, `finish at top speed`, `end at top speed`, `finish strong at the end`, `end with a bang`, `big ending`, `hard finish`, `fast finish`, `all out finish`, `all-out finish`, `finish with a bang`, `finish with a burst`, `big finale`, `grand finale`, `strong finisher`, `intense finisher`, `finish with a finisher`, `finish with a finale`.

## Pace

### Very slow

Use up to 20% of your speed limit.

Also recognizes `extra slow`, `super slow`, `very gentle`, `very light`.

### Slow

Use up to 35% of your speed limit.

Also recognizes `slow speed`, `slow pace`, `slowly`, `leisurely`, `relaxed`, `easy`, `light`, `mellow`, `low intensity`, `slow paced`.

### Moderate

Use up to 60% of your speed limit.

Also recognizes `medium`, `medium speed`, `normal speed`, `medium intensity`, `moderately paced`, `moderately`, `balanced`.

### Fast

Use up to 85% of your speed limit.

Also recognizes `fast speed`, `fast pace`, `quick`, `brisk`, `intense`, `intensive`, `vigorous`, `high intensity`, `fast paced`, `energetic`.

### Very fast

Use up to 95% of your speed limit.

Also recognizes `extra fast`, `very intense`, `super fast`, `rapid`, `rapidly`.

## Timing

### With breaks

On AI Ultra the position holds still. On VacuGlide 2 the motor rests with both valves closed.

Also recognizes `with rests`, `with pauses`, `include breaks`, `take breaks`, `allow breaks`, `with recovery breaks`, `with rest periods`, `with rest stops`, `with occasional breaks`.

### No breaks

Keep the moving phases together without scheduled rests.

Also recognizes `no rests`, `no pauses`, `continuous`, `nonstop`, `non-stop`, `without pauses`, `without stopping`, `without any breaks`, `no stopping`, `no stops`, `uninterrupted`, `keep going`, `keep it up`, `keep the motor running`, `without a break`, `without a pause`, `no rest periods`, `don't let up`, `dont let up`, `do not let up`, `never let up`, `minimal recovery`, `no recovery`, `without breaks`, `without rests`, `no rest`, `no pause`, `without any pauses`, `no rest breaks`, `no stopping at all`, `keep moving`, `keep it going`, `keep it moving`, `do not stop`, `don't stop`, `never stop`, `no interruptions`, `non stop`, `continuously`, `zero breaks`, `no downtime`.
