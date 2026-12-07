# AeroNav GCS (Android) — recovered source

Recovered on 2026-12-06 from the debug APK `AeroNav_GCS.apk`, version 2026.7.19 (versionCode 26071900). Current version: 2026.12.6 (26120600).

## What's here

| Path | Status |
|---|---|
| `app/src/main/assets/` (`gcs.html`, `minimap.html`, `qrcode.js`, `pdef_*.json`, Leaflet) | **Byte-for-byte original.** The whole GCS UI, including your comments. |
| `app/src/main/java/com/aeronav/gcs/*.java` | **Decompiled from the APK, then cleaned up.** The logic, class names, method names and field names are yours. Your comments are gone. |
| `app/src/main/res/xml/` (USB device filter, FileProvider paths) | Original. |
| `AndroidManifest.xml`, Gradle files | Rebuilt to match the APK (AGP 8.2.2, compileSdk 34, minSdk 26). |

## Hand-reconstructed parts (check these first)

The decompiler couldn't turn these back into clean Java, so I rewrote them from the raw bytecode:

- `VideoFeed.chooseMode()` scores each UVC mode by distance from 1920x1080, then prefers MJPEG, then picks the frame rate closest to 60.
- `UpdateChecker.checkAsync()` / `downloadAndInstall()` use the same requests, timeouts, messages and install flow as before, rewritten as try-with-resources/finally.
- `MainActivity.heartbeatCrcValid()` was written out as straight-line nested calls by the decompiler, and is now a loop that gives the same result.

Other cleanup: lambdas and anonymous classes were restored, constants the decompiler had replaced with unrelated library fields (hutool / kotlin) were put back as literals, and `private` modifiers were restored.

## Building

Open the folder in Android Studio and let it sync. If it asks, let it generate the Gradle wrapper. The source passed a Java syntax check, but there was no Android SDK available during recovery, so it hasn't been compiled yet. Expect at most a few small fixes on the first build.

Library versions: AppCompat 1.6.1 and Core 1.13.1 come from the APK's metadata. The versions of usb-serial-for-android (3.8.1) and UVCAndroid (1.0.7) are best matches, so adjust them if you pinned different ones.

The in-app updater reads releases from `github.com/Rwith/AeroNav`.

## New look (2026-12-07, v2026.12.7)

Map-first layout for phone and tablet. All flight logic is unchanged; only the screen around it.

- **Flying screen:** slim top bar (mode, armed state, battery, GPS, flight time, signing lock, Menu).
  Small floating cards for altitude, airspeed and distance home (with the glide check), wind and
  waypoint chips, an artificial horizon with heading, and Follow / zoom buttons.
- **Quick mode buttons** bottom-left: RTL is fixed; tap a button to switch mode, hold it to put a
  different mode on it (saved per vehicle type). Settings → Add for up to 3 more.
- **Mode picker:** tap the mode in the top bar for every mode, with QuadPlane VTOL modes in their own group.
- **Arm / disarm** only appears on the ground (disarmed, or armed and stopped for 2 s). The telemetry
  sheet still has the full arm button and safety override.
- **Pre-arm failures** float over the map as shadowed text with a hint; tap goes to Calibrate or Logs.
- **Telemetry sheet:** the old right-hand panel (all tiles, battery, all modes, arm) slides up from the handle.
- **Menu:** Mission, Tuning, Parameters, Calibrate, Video, Signing, Connection, Logs, Settings, Reboot FC.
  Each opens a full page with a back-to-map button and a live status pill.
- **Video:** the video window is now bottom-right. Full-screen video shows only RTL and a small round
  map; tap for the other controls (they hide again after 5 s, adjustable). Tap the round map for the map.
  Native change: `applyVideoLayout()` keeps the transparent page above the video in full screen and
  calls `window.onVideoMode(live, full, pip)`; new bridge method `Android.setVideoFull(boolean)`.
- **Background notification** (while the app is in the background and the link is up): title
  "FBWA · Armed · 120 m · 61 km/h", a summary line, expanded lines (alt/speed/home, battery and
  time left, glide check, current waypoint), a battery bar, and **RTL** (tap twice) / **Open** buttons.
  RTL is handed back to the page so it goes out signed when signing is on.
- **Warning pop-up** over other apps: low battery (20 %, then 10 %), GPS fix lost, can't glide home.
- **Android 16 Live Update**: requests promotion (status-bar chip like "120 m · 64%" or "RTL · 1.2 km",
  lock screen / always-on card, mission progress bar with one segment per leg). Needs the new
  `POST_PROMOTED_NOTIFICATIONS` permission (added to the manifest) and Live Updates allowed for the app.
  The page composes all text (`_composeNotif` in gcs.html) and sends it with `Android.setNotif` once a second.
- Tests: `tools/caltest/run.js` (100 checks) and `tools/caltest/ui_redesign.js` (44 checks).
- **Calibration pages** in the new style: Compass | Accel | Level tabs; compass shows the coverage
  sphere, a progress ring per compass and an orientation checklist that ticks off from live attitude
  (nose down/up, each side, upside down, level); accel shows a large pose card and a 6-position checklist.
  The calibration logic is unchanged (wrapped, not rewritten).

## Calibration fixes (2026-12-06)

Changes to `gcs.html`, checked against ArduPilot's MAVLink calibration protocol and source code.

**Compass**
- Fixed: the app sent `SET_MESSAGE_INTERVAL(MAG_CAL_REPORT, -1)`. ArduPilot reads `-1` as *stop sending*, so the success/fail result never arrived. Progress and report are now both requested at 2 Hz and handed back to the default rate when the cal ends.
- Fixed: the "Accept at 90%" button. ArduPilot's ACCEPT only works on a calibration that has already finished, and sending it mid-run *stops* the cal. Step 1 also tops out at 33%, so the 90% check could never fire correctly. Autosave handles saving now. Accept only appears if a fit succeeded but wasn't saved.
- Each compass is now tracked separately (internal + GPS mag). The progress bar shows the compass that's furthest behind, and the cal only finishes once every compass reports.
- Strictness now sets `COMPASS_CAL_FIT` (8 / 16 / 32), which is the fitness check that causes "Failed". `COMPASS_OFFS_MAX` stays at the default except on RELAXED (3000). Changing strictness mid-run restarts the cal, because the FC only reads these at start.
- Failure messages now name the reason (fit, orientation, field strength) and what to try. Stale reports from a previous run are ignored. Armed aircraft are blocked with a clear message.
- A **Reboot FC** button appears after a successful cal. ArduPilot won't arm until it reboots ("Compass calibrated requires reboot").

**Accelerometer**
- Fixed: "Level" was sending `param5=4`, which is the *simple accel cal*. That cal overwrites the accel offsets and resets scale factors. Level/trim is `param5=2`.
- Added the full **6-position** cal (`param5=1`). The FC drives it by sending `COMMAND_LONG MAV_CMD_ACCELCAL_VEHICLE_POS` (42429) to the GCS, and the app now handles that. It shows each pose with a diagram and confirms back to the FC. If a confirm is lost on the link, the button re-enables. Late duplicate rejections from broadcast sends are ignored.
- The three modes are now 6-POSITION / LEVEL / SIMPLE. Recommended order is 6-position, reboot, then level.
- The "no response" timeout went from 4 s to 20 s, because the FC only replies after its gyro cal/sampling finishes.
- Reboot prompt after 6-position and simple cals.

**Other**
- `COMMAND_ACK` parsing tolerates MAVLink2 zero-trimmed payloads.
- Calibration dialogs use a two-column layout on landscape phones so the buttons stay on screen.

## Link and safety fixes (2026-12-06)

**In `gcs.html` (already in the 2026.12.6 APK)**
- **Mission download:** `CRC_EXTRA[43]` was 149 instead of 132, so the FC dropped every `MISSION_REQUEST_LIST`. Each waypoint was also requested in two formats at once, and every reply triggered the next request, which doubled the traffic per waypoint. Now there's one request at a time, only the expected reply is accepted, retries are capped with a 30 s back-off, and a loaded mission is never downloaded twice.
- **Every incoming frame is CRC-checked.** The tables cover all 301 ardupilotmega messages, generated from pymavlink (previously only HEARTBEAT was checked, and 5 handled messages had no CRC value). Impossible lengths are rejected straight away, so noise on serial radios can no longer become fake telemetry or stall the parser.
- **MAVLink2 zero-trimmed payloads are padded back to full length,** so e.g. GPS dropping to 0 sats / no fix is no longer ignored.
- **"Unknown" sentinels are decoded:** battery % -1 (was shown as 255%), voltage and heading UINT16_MAX.
- **Event log text is HTML-escaped,** and PARAM_VALUE names other than `A–Z 0–9 _` are rejected. Both STATUSTEXT and parameter names could otherwise inject script with access to the Android bridge.
- **The GCS heartbeat now reports autopilot = MAV_AUTOPILOT_INVALID (8).**
- **Commands use `Android.sendToVehicles` when the Java side has it,** otherwise `sendBroadcast` as before.

**In Java (in the 2026.12.6 APK, patched into classes3.dex via smali; source updated to match)**
- `Bridge.sendToVehicles`: one copy of each command per vehicle, instead of subnet broadcast + 255.255.255.255 + unicast.
- The UDP peer list only adds sources that sent a valid vehicle heartbeat. It used to add every sender, and grew without limit.
- "Link alive" now updates only on vehicle heartbeats, so other Wi-Fi traffic can't hide a link loss.
- `LinkService` no longer stops itself 60 s after the link drops.

### Testing
`tools/caltest/` has a simulated ArduPilot FC and a headless-Chrome test runner (23 scenarios, 100 checks), plus `capture.js`, which dumps every outgoing message for decoding with pymavlink:

    npm i playwright && node tools/caltest/run.js app/src/main/assets/gcs.html

(`run.js` points at `/usr/bin/google-chrome`. Change `executablePath` if your Chrome is elsewhere.)

## Mini-map gesture (2026-12-06)
In fullscreen video, swipe the bottom-left mini-map left or down to hide it. Tap the video to bring it back. Tapping the map still exits fullscreen, and the map shows again each time you enter fullscreen. (`MainActivity`: `miniMapHidden`, an `applyVideoLayout()` wrapper, and the touch handler.)

## Fixed-wing HUD cells (2026-12-06)
New HUD cells (drag to reorder like the others):
- **AIRSPEED**, from VFR_HUD.
- **WIND**, the FC's wind estimate (speed and direction it blows from). WIND and BATTERY_STATUS are requested at 1 Hz.
- **GLIDE HOME**: reachable glide distance ÷ distance home, using the glide ratio set in Settings (default 8), corrected for the head/tailwind on the track home at `AIRSPEED_CRUISE`/`TRIM_ARSPD_CM`. Green ≥ 1.5×, amber 1.0–1.5×, red < 1×. Planes only.
- **FLIGHT TIME**, timed from arming, and held after disarm.
- **BATT LEFT**: the FC's `time_remaining` if it sends one, else remaining mAh (`BATT_CAPACITY`) ÷ smoothed current.

## MAVLink2 signing (2026-12-06)
Settings → Link security.
- The key is SHA-256(passphrase), compatible with Mission Planner and MAVProxy.
- With a key set, every outgoing frame is MAVLink2-signed (link_id, 48-bit timestamp, 6-byte SHA-256 signature).
- "Send to aircraft" sends `SETUP_SIGNING` (256). This is refused while armed, and USB is recommended. "Disable on aircraft" sends an all-zero key, signed.
- Incoming frames signed with a different key are dropped and logged. Once a vehicle has been seen signing, its unsigned frames from the network are dropped as spoofed, except RADIO_STATUS/RADIO and anything over USB.
- Recovery: ArduPilot always accepts unsigned commands over USB.
- Verified with pymavlink in both directions (`capture_signed.js`, `inbound_signed.json`).

## Tuning tab (2026-12-06)
Setup → Tuning. The drawer widens to show cards side by side.
- **Fixed-wing cards:** Roll, Pitch, Yaw/rudder (rate PIDs, time constants, max rates), Speed & height (TECS), Navigation (L1), Airspeed & throttle, Autotune.
- **VTOL (Q) cards** (shown when `Q_ENABLE` > 0): Roll/Pitch/Yaw rate PIDs and filters, Angle & feel (angle P, input TC, accel limits, lean angle), Position & altitude, Motors & filters, QAutotune.
- **Renames handled:** each row lists candidate names and uses whichever the FC reports, so renamed params work on old and new firmware (`AIRSPEED_CRUISE`/`TRIM_ARSPD_CM` in m/s, `Q_P_NE_*`/`Q_P_POSXY_*`, `Q_P_D_*`/`Q_P_POSZ_*`…, `Q_A_ACC_*_MAX`/`Q_A_ACCEL_*_MAX`). Rows the FC lacks are hidden.
- **Editing:** − / + nudges about 5 % on a clean 1/2/5 step (fixed steps for integers and limits), or tap to type.
  - Changed values turn amber and show the old value with "undo".
  - "Link roll & pitch rate" mirrors VTOL rate edits.
  - Typical ranges only warn. Writing asks for confirmation if a value is unusual or the aircraft is armed.
  - Writes use the confirm-by-echo param path, and edits clear once the FC echoes them back.
- **Typing values:** tap a value box (it selects its contents), type, and press Enter/Done to commit.
- **⏻ Reboot FC** in the Setup header (every tab). It asks first, refuses while armed, warns about unwritten tuning changes, and re-downloads params after the reboot.
