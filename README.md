# Elliptical Circuits (proof of concept)

A web app that plays circuit workouts on a ProForm elliptical. It connects over Bluetooth and
**changes the machine's resistance automatically** as the circuit moves from one segment to the next.

- 6 built-in circuits: Quick Sync Test, Rolling Hills, HIIT 30/30, Pyramid, Tabata, Endurance Climb
- Live metrics: strides/min (with target), watts, speed, heart rate, distance, kcal
- **Beginner / Intermediate / Advanced** for every circuit: level caps of **6 / 10 / 14** (on a 16-level
  machine; scaled on others) with the circuit's shape scaled into that range, plus interval length;
  remembered per circuit
- **Max level** control during the workout: lower or raise the cap live if a session is too heavy or too easy
- **Adjustable time** (Rolling Hills, Pyramid, Endurance Climb): each shows its suggested time; −/+ changes it in 1-minute steps (40 %–300 %),
  scaling every segment proportionally; Reset returns to the suggestion. Tabata, HIIT 30/30 and the Quick
  Sync Test are fixed protocols and keep their set time
- **Guided workout**: "Next up" countdown banner, spoken cues (segment, level, halfway), beeps,
  cadence coaching relative to your own warm-up rhythm, a check that the machine reached the level,
  and auto-pause/resume when you stop and start moving
- **Never lose a workout**: the session in progress is saved every few seconds; if Bluetooth drops the app
  pauses, reconnects automatically (no device picker) and carries on, and after a reload or closed tab the
  circuits screen offers **Resume** from where you stopped
- **Tap the circuit chart** to jump to any point; elapsed / remaining time always at the top
- **⚙ Settings page**: coach (spoken cues, voice, how chatty – Quiet/Normal/Chatty, pace feedback,
  auto-pause), machine info and reconnect, clear history, and *Diagnostics* (resistance test,
  Bluetooth inspector, command format, raw log, voice list, connection log)
- **Coach voice "Jessica"** (ElevenLabs, pre-recorded – iOS web apps only get robotic system voices):
  segment announcements, "coming up", pace feedback (falling behind / too fast / back on track),
  motivation every 60–90 s, hard-effort boosts, milestones. Phrases rotate like a shuffled deck.
  Edit lines in `tools/voice-script.mjs`, then `node tools/generate-voice.mjs` (needs an ElevenLabs key;
  only missing clips are generated). The phone's voice remains a fallback/option in *Voice* settings
- **📈 History page**: Day (every workout in detail with a mini chart), Week (kcal / distance vs the
  same days last week, Mon–Sun bars), Month (calendar heatmap, weekly breakdown, best day), plus streak
  and personal records. The circuits screen shows the last 3 with *See all*
- **Summary screen** with time, distance, kcal, watts, level, cadence, "on pace" %, and a chart; past
  workouts are saved on the device under *Recent workouts*
- Manual −/+ override for the current segment; screen kept awake while riding
- **Simulator mode**, so you can develop and demo without the machine

**Live app:** https://digobh.github.io/elliptical/ (open in Chrome on Android, or **Bluefy** on iPhone/iPad)

## Quiver Raid (game mode, `game/`)

An 80s-arcade take on the same workouts: **…/elliptical/game/**. Your legs are the only controller:
keep the pace and the attack drone stays behind your jet; fall behind and it catches you (you lose a
shield, the workout carries on). A **speed vs goal** meter under the screen is the key to control.
The terrain looks ahead: a harder segment narrows the canyon before you reach it (a bridge marks each
change) and sends **enemies** at you – on pace your guns shoot them down, too slow and they damage your
armour. Five terrains by resistance (meadows, desert, snow, volcano, recovery lagoon), each with its
own enemies; scroll speed follows your pedalling. Recoveries are fuel stations that repair a shield and
armour; combos build while you're on pace; mini-challenges (Burst, Gorge, Escape, Storm) every 2–3
minutes. INFO shows the raw machine data (troubleshooting auto-pause).

**Flight:** missions start on an aircraft carrier – start pedalling to take off. Your pace is your
altitude: on pace you cruise high, slower you sink, much slower you skim the water, and if you stop the
jet splashes into the river (costs a shield; the drone circles) until you pick the pace back up and
take off again. Rock ridges across the canyon (before climbs and during hard segments) must be cleared
by flying high enough; hard segments squeeze into narrow gorges. Shadow, spires, arches, two cloud
layers and birds give a sense of height; an ALT gauge shows the clearance you need.

**Missions:** each mission has a **map** (game/map.js) built from its structure (game/plan.js): terrain
bands, resistance line, take-off, ridges, enemy zones, fuel stations and gorges. Tap a mission for the
**briefing**: big map, counts, difficulty (with its max level) and total time (not for fixed
protocols), shared with the classic app. Take-off runs at level 6 (scaled) until 20 s after lift-off,
then you glide at the circuit level; +2 while climbing to each ridge (never during a rest).

**Asset pipeline:** every game asset is its own low-poly module in `game/assets/` (shared palette and
helpers in `kit.js`; `aircraft.js` = hero jet, drone, enemies; `valley.js` = Valley Run set pieces;
`index.js` = registry with draft/locked status). Review them one by one – rotate, zoom, trigger
states – in the **asset viewer** at **…/elliptical/game/asset-viewer/**.

**Flight Lab** (`game/lab/`, …/elliptical/game/lab/): the plane and the valley only, to tune the core
feeling step by step. Altitude is locked to a machine value (speed by default; or cadence / watts) with
adjustable take-off and full-altitude points; speed, cadence, altitude and the raw machine data are on
screen, with resistance −/+.

**Views:** a **3D chase camera** (default, `game/themes/canyon-3d.js`, Three.js r170 vendored in
`game/vendor/`, MIT) – canyon walls rise and close in with resistance, bridges to fly under at each
change, enemies and the drone in 3D, field of view widens with speed – or the **Retro 2D** top-down
view. Choose on the mission screen; both share the same rules. The circuit,
resistance control and Jessica work exactly as in the main app (shared modules, imported read-only);
game logic is theme-independent (`game/rules.js`, unit-tested) and each look is a theme
(`game/themes/canyon-jet.js`). Missions are saved to the same History, with hi-scores per mission.

## Run it locally

```bash
npm start          # → http://localhost:8080 (no dependencies to install)
npm test           # protocol + workout-engine unit tests
```

Web Bluetooth needs a **secure context**. `http://localhost` counts as one. To use a phone or tablet on
the machine, host the folder over HTTPS (for example with GitHub Pages) and open it in:

| Device | Browser |
|---|---|
| Android | Chrome |
| Windows / macOS / ChromeOS | Chrome or Edge |
| iPhone / iPad | **Bluefy** (Safari has no Web Bluetooth) |

## How the machine is controlled

The app uses the standard Bluetooth **FTMS** (Fitness Machine Service, `0x1826`) profile:

1. Reads *Supported Resistance Level Range* (`0x2AD6`), so circuits adapt to machines with levels 1–22, 1–24, 1–26 and so on.
2. Subscribes to *Cross Trainer Data* (`0x2ACE`), or *Indoor Bike Data* (`0x2AD2`) as a fallback, for live metrics.
3. On the *Control Point* (`0x2AD9`): **Request Control** → **Start**, then **Set Target Resistance Level** (`0x04`)
   at every segment change. Each write waits for the machine's acknowledgement, and the result is shown in the connection log.

Circuits store intensity as **% of the machine's range** (see `src/workout/circuits.js`). The engine converts it
to a real level.

### ProForm Endurance 420E and other iFit "I_EL" ellipticals

These consoles use iFit's own Bluetooth protocol (service `00001533-1412-efde-1523-785feabcd123`),
not FTMS, and only accept commands after an **unlock key** that is specific to the console model.

- **ProForm Endurance 420E** (`src/ble/ifit-420e.js`): the exact message sequence of the official
  iFit app, recorded from an iOS Bluetooth log. It covers the unlock key, setup, the "start workout"
  command (mode 2), the status polls and the end of the workout. The console has **16 levels**
  (raw value = 625 × level − 1). Resistance, watts, speed, distance and elapsed time are decoded
  from the status reply. The tests check every command against the recording byte for byte.
- **Other I_EL consoles**: QZ's default driver, ported from
  [QZ / qdomyos-zwift](https://github.com/cagnulein/qdomyos-zwift) (GPL-3.0). It tries all 79 unlock
  keys found in QZ's iFit drivers (`src/ble/ifit-keys.js`) and remembers the one that works.

To support another console whose key isn't known, record the iFit app with Apple's
*Bluetooth Logging* profile (sysdiagnose, `logs/Bluetooth/*.pklg`) and decode it the same way.

### If your ProForm does not show up / ignores resistance

ProForm/iFit models differ:

- **Newer iFit models** often expose FTMS directly. They appear in the Bluetooth picker. Run *Quick Sync Test* first.
- **Older iFit models** use a proprietary Bluetooth protocol and don't advertise FTMS. The practical route is the
  open-source **QZ (qdomyos-zwift)** app. It speaks the ProForm protocol and re-broadcasts the machine as a standard FTMS
  device, which this app can then connect to.
- If it connects but resistance doesn't change, open *Advanced* and try the `uint8` / `sint16` command format.
- Only one app can control the machine at a time. Close iFit (or QZ's own control) on other devices.

## License

GPL-3.0 (see `LICENSE`). The iFit protocol code is derived from QZ (GPL-3.0).

## Code map

```
src/
  ble/ftms-parse.js     pure FTMS encode/decode (unit-tested)
  ble/connect.js        device picker, chooses the FTMS or iFit driver
  ble/ftms-device.js    FTMS over Web Bluetooth, command queue, ack handling
  ble/ifit-protocol.js  iFit I_EL packets + parsing (unit-tested against QZ)
  ble/ifit-420e.js      ProForm 420E profile recorded from the iFit app
  ble/ifit-keys.js      unlock keys collected from QZ
  ble/ifit-device.js    iFit driver: identify, unlock, start, poll, resistance
  ble/inspector.js      lists any device's services (diagnostics)
  ble/simulator.js      fake elliptical with the same interface
  workout/circuits.js   circuit definitions + %→level mapping
  workout/engine.js     clock, segments, pause/skip/nudge, pushes resistance
  workout/difficulty.js Beginner / Intermediate / Advanced transforms
  workout/coach.js      relative cadence targets + auto-pause detection
  workout/recorder.js   per-second samples → workout summary
  workout/history.js    saved workouts (localStorage)
  workout/session.js    workout in progress, for resume after a drop or reload
  ui/voice.js           system voice ranking/picking (fallback)
  ui/coach-audio.js     plays Jessica's clips, chained into sentences
  workout/talk.js       when the coach talks: pace, motivation, boosts, milestones
assets/voice/jessica/   89 coach clips + manifest (generated)
tools/voice-script.mjs  everything the coach says
tools/generate-voice.mjs  ElevenLabs generator
  ui/summary-chart.js   level / watts / cadence chart
  ui/history-view.js    History page (day / week / month)
  workout/stats.js      periods, totals, comparisons, calendar, streaks, records
  ui/profile-chart.js   SVG circuit profile with playhead
  main.js               UI wiring + telemetry bus for the 3D phase
```

The machine interface is small (`connect`, `setResistance`, `range`, `data` events). Another backend, such as a
direct ProForm-protocol driver, can be added later without touching the rest of the app.

See [docs/ROADMAP.md](docs/ROADMAP.md) for the 3D virtual-world phase.
