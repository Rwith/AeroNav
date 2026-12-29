# AeroNav GCS (Android) — recovered source

<img src="docs/icon.png" width="96" alt="AeroNav GCS icon">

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

## Video recording (v2026.12.29.9)
- `VideoRec` gives the UVC library a second surface, copies each picture to a MediaCodec H.264 encoder on its own thread, and `Mp4Out` writes a fragmented MP4 that becomes an ordinary one when it's closed. The live picture never waits for either.
- `rec.js` decides when (button, every flight, again after a dropout). Page API: `recStart(name)`, `recStop()`, `onRec(what, text)`.
- `PageUpdate.SHELL` is 2: `AeroNav.update` files from here on need this app, and older ones are offered the APK.
- Tests: `tools/caltest/rec_test.js`. `VideoRec` has run on a stand-in Android only.

## Aircraft setup (v2026.12.29.3 – .7)
- **Setup pages**, laid out like Mission Planner's: Radio Calibration, Flight Modes, Servo Output, FailSafe, Battery Monitor, Motor Test, Serial Ports. Saved as they're changed, locked while armed; anything that can turn a motor asks for the propeller to come off. ArduPlane refuses motor commands while a motor test runs, so Stop switches the safety on until the test has run out.
- **Parameter files** (`.param`): save, or load, compare and write the ticked ones. Calibration, ports and IDs start unticked.
- **Planner**: height above the ground, fences, rally points, survey grid.
- **Battery profiles** also hold failsafes, a watt limit, arming limits, thrust compensation, throttle, and speeds worked out from the weight.
- **"No internet"** needs several failed map squares and two sites that don't answer; squares that failed are tried again.

## Commands that must arrive (v2026.12.28.1)

- `sure.js` repeats mode changes, arm/disarm and tap-to-fly until the aircraft confirms, and warns if it doesn't. A newer command replaces an unfinished one; if the mode changes to something else meanwhile, the app gives way.
- Tap-to-fly uses COMMAND_INT / DO_REPOSITION. ArduPlane takes only the altitude from SET_POSITION_TARGET_GLOBAL_INT.
- A mission upload whose final MISSION_ACK is lost is read back and compared.
- Tests: `tools/caltest/commands_test.js`.

## Telemetry for 915 MHz ELRS (v2026.12.27.3)

- Settings → Telemetry rate → **915 MHz** (`slim` in `telrate.js`): streams stay at 1/s, then `_trSeen` slows or stops single messages with SET_MESSAGE_INTERVAL. About 290 bytes a second instead of 700–900.
- ArduPilot saves stream rates but not message intervals, so a restarted aircraft sends normally again and the radio's own readings never depend on the app.
- Auto steps down to it on a struggling link. Settings shows the bytes a second arriving.
- Tests: `tools/caltest/slimrate_test.js` (an ArduPlane-like sender behind a 435 bytes-a-second link).

## Link loss (v2026.12.27.2)

- Any CRC-valid message from the autopilot (same system and component id) counts as contact; RADIO_STATUS and RADIO don't.
- Parameters and mission survive a gap. A jump in `time_boot_ms` (over 15 s) means a restart, and they're read again.
- `UdpLink` replaces the old receive loop: a new socket after 4 s of silence, or at once when `WifiHold` sees Wi-Fi return. `WifiHold` needs `CHANGE_NETWORK_STATE`.
- Heartbeats go straight to known aircraft; the broadcasts go out only every fifth time.
- Tests: `tools/caltest/linkloss_test.js`.

## Log downloads in the background (v2026.12.27.1)

- `BgWork` holds a partial wake lock while a log downloads (`Android.keepAwake`, renewed each minute, lets go after 3) and posts the finished / stopped notification (`Android.notifyDone`).
- `LinkService` calls the page's `bgTick()` every 2 s, because Android slows a hidden page's timers. Incoming LOG_DATA also drives the watchdog.
- `_fclNotif()` fills the ongoing notification with the download's progress.
- Tests: `tools/caltest/fclogs_test.js` runs two downloads with the page hidden and its timers stopped.

## Antenna tracker output (v2026.12.17.1)
- `tracker.js`: 10 Hz MAVLink v1 GLOBAL_POSITION_INT (+ HOME_POSITION every 2 s) to UDP 14560, to the
  subnet broadcast or a typed IP (Settings → Antenna tracker, `gcs.tracker`).
- Prediction between real fixes: turn rate = 0.6·g·tan(bank)/airspeed + 0.4·Δtrack/Δt (±1.2 rad/s), position
  advanced along that arc at ground speed, height at the climb rate; a new fix's error is eased out over
  ~0.3 s; hold after 2 s without a fix, stop after 10 s. GLOBAL_POSITION_INT's vx/vy/vz feed it (`trkOnFix`).
- Native: `Bridge.trackerSend(host, port, b64)` → `TrackerOut` (own broadcast socket, NetBind to the
  tracker's network; works with USB telemetry too).
- Firmware for an ESP32-S3 tracker: `../antenna-tracker/`.
- Tests: `tools/caltest/tracker_test.js` (15): orbit and S-turns-with-wind accuracy vs straight-line and none,
  easing, hold/stop, frames, settings.

## Spoken reasons when arming is refused (v2026.12.16.1)
- `armsay.js`: an arm attempt that fails — Hold to arm, or the transmitter's switch/stick — is spoken in
  plain words ("Can't arm: GPS not ready, and 1 more") with a toast. `armWhyWords()` maps common ArduPilot
  PreArm/Arm texts; anything else is read as sent, cleaned up.
- An attempt is: within 4 s of our arm command, an "Arm:" message, or a PreArm message seen again 1.5–20 s
  after the last copy (ArduPilot only repeats them every 30 s on its own). Reasons in a 0.7 s burst are
  gathered into one line. A refused arm command (COMMAND_ACK 400) with no fresh reason uses the latest ones.
- Voice → Callouts → "Why it won't arm" (`armWhy`, on by default); the toast shows either way.
- `fcsim.js`: MAV_CMD_COMPONENT_ARM_DISARM, with `sim.armRefuse` to refuse and send PreArm texts.
- Tests: `tools/caltest/armsay_test.js` (14).

## New Year's Eve theme (v2026.12.15.1)
- `xmTheme()`: 31 Dec – 1 Jan is New Year, the rest of 1 Dec – 6 Jan is Christmas. One switch,
  Settings → Screen & alerts → **Holiday themes** (`gcs.xmasOff`), with a 60-second **Preview** of New Year.
- New Year: gold/silver lights on the top bar's edge (faster twinkle), a party hat on Menu, fireworks
  (CSS bursts) and "Happy New Year YYYY" on the loading screen.
- Midnight into 1 Jan: `xmFireworks()` draws ~7 s of fireworks on a canvas behind the map widgets
  (z-index 590, no taps) plus a toast. Never while armed or armed in the last 10 minutes (`_xmArmed`,
  covers a link drop mid-flight): then only a log line. Stops at once if the aircraft arms.
- Version numbers follow the build date again: 2026.12.15.1 (versionCode 26121501, above 26121214).
- Tests: `tools/caltest/nye_test.js` (16).

## Telemetry rate Auto: better ELRS detection, steps down on a struggling link (v2026.12.12.14)
- `trShared()`: a link shared with the sticks is RSSI_TYPE = 5 **or** any `SERIALn_PROTOCOL` 1/2 with
  `SERIALn_BAUD` = 460 (ExpressLRS's ArduPilot setting; SiK runs at 57). Auto reads RSSI_TYPE and
  SERIAL1–7 PROTOCOL/BAUD if the parameters aren't loaded. Shared → 1 a second.
- `_trWatch()` (every 2 s, Auto only): over a 8–12 s window, ≥ 8 % packet loss (MAVLink sequence gaps,
  ≥ 40 packets) or RADIO_STATUS txbuf averaging < 40 % free steps the rate down 5 → 2 → 1 a second
  (log line + toast; Settings says why). Waits 10 s after any rate change and skips parameter downloads.
  Stays down until a rate is picked in Settings or the app restarts. A rate you pick is never changed.
- Tests: `tools/caltest/trate2_test.js` (16).

## OSD: HD grid size done automatically (v2026.12.12.13)
- OSD_TYPE = 5 (MSP DisplayPort) only: each enabled screen still at 30×16 is set to 50×18
  (`OSDn_TXT_RES = 1`, fine on DJI, Walksnail and HDZero; 60×22 stays manual as it garbles HDZero) and its
  items are spread out to fit, as edits waiting for Write. A note under the preview says so.
- `_osdRescale`: an item's left edge is scaled across the room it has (grid width − item width) and its row
  across the rows, so corners stay corners. Screens already laid out beyond 30×16 only get the size change.
- Changing the grid by hand moves the items the same way; the HD / Analog buttons (OSD off) write the grid
  and positions with the type, then reboot once the FC has them all.
- Analog + HD together (OSD_TYPE2) is labelled as such and left alone.
- Tests: `tools/caltest/osdhd_test.js` (22).

## HD video no longer drops telemetry (v2026.12.12.12)
- `UsbLink.dropAv`: devices with a video (class 14) or audio (class 1) interface are never opened as
  a telemetry radio (goggles, video receivers and capture cards can expose a CDC serial port).
- A USB serial device that opens no longer stops Wi-Fi UDP. `MainActivity.promoteUsb()` switches
  over only when `feedLinkParser` hears an aircraft heartbeat on it; a USB device that never carried
  telemetry going away changes nothing.
- `NetBind.bind`: the UDP socket is tied to the Android network whose subnet holds the aircraft's
  address (on start, and again when the FC is auto-detected), so a USB network device or mobile data
  becoming the default network can't take the traffic. No match (phone as hotspot) → unchanged.
- Native only; can't be exercised by the browser tests. `NetBind.same` checked with a plain Java test.

## Offline maps (v2026.12.12.9)
- Every satellite **and label** tile the map shows is kept in IndexedDB `aeronav-tiles-v2`
  (`i/z/x/y`, `l/z/x/y` → `{b, t, f, n}`, index on `t`) and served from there first. The flight report,
  mini-map and video map use the same `CachedLayer`.
- Size limit (Menu → Offline maps: 256 MB–4 GB, default 1 GB); over it, least recently used tiles are
  removed down to 90 %. Running total kept in the `meta` store. "Save maps as I look at them" can be switched off.
- No signal and a tile missing → the nearest saved tile from up to 6 zooms out is enlarged; a toast says
  "No internet · showing your saved map". Tiles older than 180 days are re-fetched in the background.
- **Check an area:** coverage of the map view per zoom (current zoom, 10–16, up to 19), and **Show gaps** draws a
  dashed red box on each unsaved tile at the current zoom; boxes clear as tiles save.
- No "download this area": Esri's World Imagery terms don't allow bulk/offline export outside Esri's
  own tools (its "for Export" layer needs an ArcGIS account and Esri software), so areas are saved by viewing them.
- The old `aeronav-tiles-v1` cache (imagery only, no limit) is moved across once, then deleted.
- Tests: `tools/caltest/offline_test.js` (24).

## Splash, update check on start-up, Christmas theme (v2026.12.12.8)
- **Splash (Android 12+):** `Theme.AeroNav` (`res/values-v31/themes.xml`) gives the system splash navy `#0D1117`,
  the plain neon mark (`drawable/splash_mark.xml`, inside the 2/3 safe circle) and "AeroNav / Ground Control"
  (`drawable-xxxhdpi/splash_brand.png`, 200×80 dp). Older Android gets the navy window background.
- **Hand-over:** `Splash.java` holds the first frame (OnPreDrawListener) until the page calls
  `Android.splashDone()`, 4 s at most. The page's `#boot` screen is drawn identically, so the switch doesn't show.
- **Update check:** with "Check for updates" on, `#boot` asks GitHub straight away and waits up to ~3.2 s.
  Update found and not skipped → the mark slides left (up on a tall screen) and the update comes in beside it:
  Update now / Later / What's new. Up to date, offline (quietly, nothing logged), no answer, checks off → into the map
  (after 0.7 s at least). Gets out of the way at once if the aircraft reports armed (app restarted mid-flight).
- **Christmas theme (1 Dec – 6 Jan):** small bulbs sitting on the top bar's bottom edge (inside the gap above the map
  cards, behind every widget, taps pass through, still while armed), a Santa hat on the Menu button's corner, snow and a
  hat on the loading screen. Settings → Screen & alerts → Christmas theme (`gcs.xmasOff`); the row only shows in season.
- The loading screen shows the running version under the name (v2026.12.12.10).
- Tests: `tools/caltest/boot_test.js` (38).

## Release notes rendering (v2026.12.12.7)

Updates → What's new now renders markdown **tables** and **numbered lists**. It also renders release notes that were pasted into GitHub as formatted text, which GitHub stores as HTML (`<html><body><!--StartFragment-->…`).

That HTML goes through `_updHtml`, which keeps only headings, paragraphs, lists, bold/italic, code, tables and line breaks, with no attributes. Scripts, images, links, `on*` handlers and styles never reach the page, and loose text is wrapped in paragraphs. Test: `notes_test.js` (10).

## Telemetry rate setting (v2026.12.12.6)

**Settings → Telemetry link → Telemetry rate** (`telrate.js`, `gcs.telemRate`) decides what the app asks the aircraft to send. It replaces the Flights "Detail" control, which now just shows the result and links to Settings.

| Option | What the app does |
|---|---|
| **Auto** (default) | 5/s on a telemetry radio, 1/s when `RSSI_TYPE` = 5 (ELRS, mLRS or Crossfire in MAVLink mode). Until RSSI_TYPE has been read, it asks for 2/s and requests the parameter. When it changes, it asks again at the new rate. |
| **Aircraft** | Asks for nothing (no REQUEST_DATA_STREAM, no message intervals), so the aircraft's SRn_ / MAVn_ settings stand. |
| **1/s** | Every stream at 1, as ExpressLRS recommends. |
| **2/s** | The app's old behaviour. |
| **5/s** | Attitude 10/s; position, VFR_HUD and servos 5/s; status 4/s; EXTRA3 2/s. |

- **Which streams:** requests are sent stream by stream: EXTENDED_STATUS, RC_CHANNELS, POSITION, EXTRA1, EXTRA2 and EXTRA3. It never sends ALL, and never touches RAW_SENSORS, RAW_CONTROLLER, ADSB or PARAMS.
- **ELRS warning:** choosing 2/s or 5/s on an ELRS aircraft shows a warning.
- **Saved on the aircraft:** ArduPlane saves the chosen rates into SRn_.
- **Recording:** flights keep the 5-a-second track when the rate is 5/s or the aircraft's own.

Test: `trate_test.js` (17).

## More flight data: 5 Hz detail, target vs actual, power & link (v2026.12.12.5)

**Recording.** `fldata.js` records flights 5 times a second when **Detail** is set to "5 a second" (the default; Flights → settings):

- **Faster telemetry:** the app asks the aircraft for faster streams with REQUEST_DATA_STREAM: EXTRA1 at 10 Hz; POSITION, EXTRA2 and RC_CHANNELS at 5 Hz; EXTENDED_STATUS at 4 Hz; EXTRA3 at 2 Hz.
- **Slow links:** "1 a second" goes back to 2 Hz streams.
- **Saved on the aircraft:** ArduPlane saves requested stream rates into the SRn_ parameters of the port they came in on (`persist_streamrates()` returns true for Plane), so they stay after a reboot and apply when another GCS connects (most GCSs request their own rates anyway).
- **Storage:** the 5 Hz track ("detail") is stored in IndexedDB (`aeronav-flights` / `detail`). The once-a-second track stays in localStorage, so the list and older flights work unchanged.
- **Report and replay:** both open at once with the light track, then switch to the detail when it loads.
- **Backups and import:** backups are rewritten with a `detail` field, and restore puts it back.

**21 more fields per sample** (indexes 25–45, `null` = not reported):

| Fields | Live source | .bin source | .tlog source |
|---|---|---|---|
| Roll and pitch ×10, plus their targets | NAV_CONTROLLER_OUTPUT | CTUN NavRoll/NavPitch | NAV_CONTROLLER_OUTPUT |
| Target height | alt + alt_error (m) | NTUN AltE | alt_error |
| Target airspeed | airspeed + aspd_error | CTUN AsT | aspd_error |
| Cross-track error | NAV_CONTROLLER_OUTPUT | NTUN XT | NAV_CONTROLLER_OUTPUT |
| mAh used | BATTERY_STATUS | BAT | BATTERY_STATUS |
| Lowest cell | BATTERY_STATUS voltages, 2+ cells | BCL | BATTERY_STATUS |
| Hottest ESC, average RPM | ESC_TELEMETRY | ESC | ESC_TELEMETRY |
| Telemetry packet loss % over the last second | MAVLink sequence gaps of the autopilot, every CRC-good frame | — | sequence gaps |
| Radio RX errors | RADIO_STATUS | RAD | RADIO_STATUS |
| Servo outputs 1–8 | SERVO_OUTPUT_RAW | RCOU | SERVO_OUTPUT_RAW |

ArduPlane sends aspd_error in cm/s (`GCS_MAVLink_Plane.cpp`: "incorrect units; see PR#7933"), so it's divided by 100.

**.tlog output** now includes NAV_CONTROLLER_OUTPUT (aspd_error in cm/s, as ArduPlane sends it) and SERVO_OUTPUT_RAW.

**Report** (`flreport2.js`):

- **CONTROL & TUNING card:**
  - Roll, pitch, airspeed and height vs target: RMS ("typical"), worst value and pitch bias. Measured only while airborne, leaving out manual modes, and height in FBWA/Stabilize.
  - Distance off the planned line in Auto/RTL.
  - Each servo channel that moved: its range, and the share of time at an end stop (SERVOn_MIN/MAX when the parameters are loaded; channels are named from SERVOn_FUNCTION).
- **Charts:**
  - Target (dashed) vs actual for roll, pitch, airspeed and height
  - Servo outputs
  - Battery used, lowest cell, ESC temperature, motor RPM
  - Telemetry packet loss
- **Rows:** lowest cell, hottest ESC, RPM range, packet loss (average, worst second, time over 20%) and RX errors.
- **Flags:**
  - roll RMS ≥ 6°, pitch RMS ≥ 5°, airspeed RMS ≥ 2.5 m/s, height RMS ≥ 5 m
  - a control surface at its end stop ≥ 10% of the time
  - a cell under 3.3 V, an ESC at 90 °C or more
  - average packet loss ≥ 10%
- **Replay colours:** roll off target, packet loss, lowest cell and ESC temperature.

Test: `moredata_test.js` (22). It checks the converted .tlog with pymavlink and uses the extended `gen_bin.py`, whose log adds CTUN AsT, NTUN, RCOU, BCL and ESC.

## Back navigation, chart zoom (v2026.12.12.4)

**Leaving the replay.** The replay bar has a **‹ Report** button, which reads **‹ Flights** when the replay wasn't opened from a report. It returns to where you were in one tap, keeping the report's zoom. **×** still closes to the live map. CSV / KML / .tlog are now in one **Export ▾** menu, so the bar fits a phone.

**Android back gesture.** `Back.java` asks the page via `window.onBack()` and only sends the app to the background when the page has nothing to close. `BackCb.java` provides the Android 13+ `OnBackInvokedCallback`, registered when SDK ≥ 33, and `MainActivity.onBackPressed` covers older versions. Each back steps out one level, in this order:

1. dialog
2. export menu
3. drawers
4. mode sheet
5. menu
6. report (goes to the flight list)
7. any other page (goes to the map)
8. replay (goes to the report or the list)

**Report chart zoom.** All charts and the mode strip share one time window (`_fr.v0…_fr.v1`, at least 10 s):

- **Zoom:** pinch on a chart, ctrl/⌘-scroll or trackpad pinch, double-tap, or the − / + buttons (around the cursor).
- **Pan:** two-finger drag, shift-scroll, or drag the window on the zoom bar.
- **Fit:** shows the whole flight again.
- **Following the cursor:** picking a moment outside the window slides the window to it.

Test: `navzoom_test.js` (25).

## Replay on the main screen, track colours, telemetry radio charts (v2026.12.12.3)

**Replay on the main screen.** While a flight is being replayed, the main screen shows the replayed moment instead of live telemetry: the ALT / AIRSPEED / HOME cards, horizon, heading, wind chip, battery, GPS and flight clock. The top bar reads "replay · MODE". `flreplay.js` wraps `_renderHud` and swaps `tele` for a vehicle object built from the current sample, then puts it back. Live telemetry keeps arriving underneath and doesn't overwrite the replay. The cards get a purple REPLAY badge, and the pre-arm banner and PNR chip are hidden. Closing the replay returns everything to live.

**Track colours.** A dropdown on the replay bar colours the track by:

- height, ground speed or airspeed
- RC RSSI
- telemetry RSSI at the ground or aircraft end
- battery volts or current
- climb/sink
- flight mode

Only the options the flight has data for are shown. Signal and volts run red (weak) → green (strong), climb runs from sink to climb, and modes use fixed colours. A legend shows the range, and grey means no data. The chart on the bar plots the same measure in the same colours, and the choice is remembered (`gcs.flColor`).

**Telemetry radio in the report.**

- **RC chart:** the "Signal" chart now plots RC only.
- **New charts:** a "Telemetry radio" chart shows RSSI at both ends (solid) and noise at both ends (dashed), in the radio's own units, with a note on what local (the ground radio) and remote (the aircraft radio) mean. A "Margin over noise" chart is added when the margin is meaningful.
- **Rows:** RSSI and noise are listed separately for each end.
- **When noise isn't real:** noise that is 0 all flight, or stuck on one value, is shown as not reported or as a fixed value, not as a reading. The margin is only worked out when the noise sits below the RSSI on the same scale (SiK/RFD), so radios that report noise differently (ELRS, mLRS and others) no longer get a bogus figure like "−213".
- **Replay readout:** the replay line shows `telem ground / aircraft`.

Tests: `flreplay_test.js` (28), `flights_test.js` (49).

## Open a log, convert to .tlog (v2026.12.12.2)

Flights → **Open a log** turns a log into a flight in the list, with the map replay and the full report:

- **From the phone:** an ArduPilot dataflash log (`.bin`) or a telemetry log (`.tlog`), through `<input type="file">`. The WebView had no file chooser, so `Chrome.onShowFileChooser` now opens the system document picker (any type, request 80) and `Chrome.fileResult` hands the result back.
- **From the aircraft:** each log on the flight controller has **Review** and **.tlog** buttons. The `.bin` is downloaded and saved as usual (see below), kept in memory, then opened or converted. The list is fetched again every time the page opens, keeping the old rows on screen until the new list arrives.

How a log is read:

- Files are read in 4 MB slices, so large SD-card logs never have to fit in memory as text.
- `.bin` is parsed from its FMT records. Only GPS, POS, ATT, BAT/CURR, MODE, CTUN, ARSP, BARO, XKF2/NKF2, RCIN, RSSI, RAD, MSG, ERR, EV, ARM and ORGN are decoded; everything else, IMU included, is skipped by length. Instance 0 is used.
- `.tlog` records (8-byte big-endian µs + MAVLink 1/2 frame) are parsed, and only the vehicle's own system ID is used.

What the flight gets:

- **Samples:** once a second, like a recorded flight.
- **Peaks:** bank, pitch, climb, current, speeds, minimum volts and RSSI come from the full-rate data, so a hard bank between samples isn't lost.
- **Time span:** first arm (EV 10/15 or ARM) −2 s to the last disarm +2 s. Start time comes from GPS week/ms (minus 18 leap seconds).
- **Other details:** mAh/Wh from CurrTot/EnrgTot; wind from XKF2 VWN/VWE; home from ORGN. ERR records become events, and radio failsafe (subsystem 5) also marks RC lost.
- **Housekeeping:** imported flights are starred, so keep-N doesn't prune them, and the list shows where each came from.

`.bin → .tlog` writes MAVLink 1 frames at close to full rate, with real UTC times from GPS:

- HEARTBEAT: 1 Hz, plus on every mode or arming change.
- ATTITUDE: up to 25 Hz.
- GLOBAL_POSITION_INT: 10 Hz.
- VFR_HUD: 5 Hz.
- SYS_STATUS: 2 Hz.
- WIND: 1 Hz.
- RC_CHANNELS: 5 Hz.
- GPS_RAW_INT, RADIO_STATUS, STATUSTEXT and HOME_POSITION: as logged.

Frames from before the GPS fix are held back until the time base is known. Any saved flight can also be exported as a `.tlog` (one point a second), using the new **tlog** button on the replay bar and **.tlog** in the report. Files go through `LogFile`, to the backup folder or `Download/AeroNav`.

Test: `fllog_test.js` (39). It checks every `.tlog` the app writes with pymavlink, and runs real logs (see `tools/caltest/logs/README.md`).

## Flight controller log download (v2026.12.12.1)

Menu → Logs → **Aircraft logs** lists the dataflash logs on the flight controller (LOG_REQUEST_LIST → LOG_ENTRY: number, date from GPS time, size) and downloads them as `.bin` files over whatever link is up: Wi-Fi UDP, USB or a telemetry radio. The download asks for the whole log (LOG_REQUEST_DATA 0…end), marks each 90-byte LOG_DATA chunk received, then re-requests the missing stretches (holes within 64 chunks of each other are fetched as one range) until every chunk is in; after 8 silent retries it gives up. Chunks are written at their own offset through `LogFile.java` (positional `FileChannel` writes, batched up to 48 KB per bridge call), into the flight backup folder if one is set, otherwise `Download/AeroNav` through MediaStore (pending until complete; a cancelled or failed download deletes its partial file). Files are named `AeroNav_<aircraft>_log<n>_<YYYYMMDD>_<HHMM>.bin`. Shows progress, speed and time left; more logs can be queued; LOG_REQUEST_END is sent when done so ArduPilot logs normally again. ArduPilot only sends logs while disarmed, so arming stops the download. **Erase all** (LOG_ERASE) asks first. Test: `fclogs_test.js` (29), with log support added to `fcsim.js` (packet loss, mute, rate).

## OSD layout editor (v2026.12.10.1)

Menu → OSD edits ArduPilot's on-screen display. Screens OSD1–OSD4 and their items are read from the parameter list (`OSDn_<ITEM>_EN/_X/_Y`), so it follows whatever the firmware has; unknown items show by name. The preview is the OSD's character grid (30×16 analog at 4:3; 50×18 or 60×22 HD at 16:9 from `OSDn_TXT_RES`) with one character per cell. Drag items (snapped to cells), nudge X/Y, centre, show/hide, switch screens on/off, change HD resolution; edits are held until **Write**, sent with `setParamWithRetry` and cleared when the FC echoes them. If `OSD_TYPE` is 0 it offers Analog (1) or HD/DisplayPort (5) and a reboot. Settings moved from the menu grid to a gear in the menu header so the 12 tiles still fit a phone. Items are drawn the way `AP_OSD_Screen` writes them (since v2026.12.11.1): one cell per character, numbers padded to their printf width (`%4d` → " 120"), each font symbol one cell, and the horizon/compass centred on x (x−4…x+4), the crosshair from x−1. Test: `osd_test.js` (27).

## App icon (v2026.12.9.2, fixed in v2026.12.9.3)

Neon-green flying wing (`#39FF14`, dark wing `#0D1117`), from the design canvas's "Flying wing — orange, green or neon" row, option C5. It's an adaptive icon (`res/mipmap-anydpi-v26/ic_launcher.xml`): a colour background, a vector foreground scaled to 70 % so it stays inside the 66 dp safe zone in every launcher mask, and a monochrome layer for Android 13+ themed icons. `docs/icon.png` is a 512 px render. The recovered build had no `android:icon` on `<application>` at all (the launcher drew the system default); 2026.12.9.3 adds `android:icon` and `android:roundIcon` (`tools/apk/axml_addattr.py`).

## Map buttons in a column (v2026.12.9.1)

Zoom +, zoom −, AR and Follow now stack in one column in the bottom-right corner (Leaflet's zoom control is moved into `#map-btns`). The Hold-to-arm button sits to the left of the column; with the video card showing, the column moves left of the card and the arm button sits on top of the column. On screens up to 460 px tall the buttons are 40 px and the horizon 104 px so the column clears the heading chip. In the planner only the zoom buttons show. Test: `mapbtns_test.js` (24).

## Wind direction arrow (v2026.12.8.3)

The wind chip under the flight cards shows the flight controller's WIND estimate with an arrow pointing the way the wind is blowing on the north-up map (white under 15 km/h, amber under 30, red from 30), plus the compass point it's from. The background notification adds "WIND n km/h <from>", and Settings → Lock screen numbers can show wind instead of speed as the third Android 17 metric.

## Flight backups and Android 16 target (v2026.12.8.2)

- **Backups.** Menu → Flights → Backup → Choose folder opens the system folder picker (`ACTION_OPEN_DOCUMENT_TREE`); the app keeps a persistable read/write grant (`Backup.java`, pref `backup_tree` in SharedPreferences `aeronav`). Each flight is written as `AeroNav_<name>_<YYYYMMDD>_<HHMM>_<id>.json` (`format: "aeronav-flight"`, the full flight data) when you disarm, and "Back up all now" writes every flight. Backups are never pruned. "Restore from folder" lists the files and restores one or all missing flights, starred so "keep the last N" doesn't drop them. Bridge: `pickBackupFolder()` → `onBackupFolder(name)`, `backupFolder()`, `backupWrite(name, text)`, `backupList()`, `backupRead(name)`.
- **targetSdk 36.** The app now draws edge to edge, under the camera cut-out; `Insets.java` passes the cut-out's safe insets to the page (`onSafeArea("l,t,r,b")`, also `Android.safeArea()`), which widens `--edge` so overlays stay clear. Not 37: targeting Android 17 blocks local-network (Wi-Fi UDP telemetry) traffic until the app asks for the new `ACCESS_LOCAL_NETWORK` permission. On tablets/foldables (≥600 dp) Android 16 ignores the landscape lock for apps targeting 36.
- Tests: `backup_test.js` (21) in `tools/caltest`.

## Signal strength in the flight log (v2026.12.8.1)

- RC link RSSI from RC_CHANNELS (65, byte 41) or RC_CHANNELS_RAW (35, byte 21), 0–254 → %, 255 = unknown; RC_CHANNELS wins when both arrive.
- Telemetry radio RSSI/remote RSSI/noise/remote noise from RADIO_STATUS (109). Radios inject it under their own system ID, so it's read before the unknown-sysid filter and never creates a vehicle. Units are radio-specific, so values are kept raw (charted as raw ÷ 2.54).
- Recorded as sample fields 20–24 plus a 5 Hz lowest-RC-RSSI peak; CSV gains `rc_rssi_pct,radio_rssi,radio_remrssi,radio_noise,radio_remnoise`.
- Report: Signal chart, lowest/average RC signal, signal at the furthest point, time under 30 %, signal loss per 100 m (linear fit) with a projected 30 % distance, telemetry RSSI/noise ranges and lowest margin over noise, a signal-vs-distance scatter, "Weakest RC signal" moment, flags for RC under 30 %/15 % and a telemetry margin under 10, and a Height/Signal toggle for the track colours.

## Android 17 metrics in the Live Update (v2026.12.7.9)

On Android 17 (API 37) the background notification uses `Notification.MetricStyle` (`LinkService.Metrics`): armed → Height, Speed, Battery; RTL → Home distance, Height, Battery; disarmed → Battery, GPS sats. Battery is coloured safe/caution/danger from the aircraft profile's low/critical levels. AUTO missions keep the Android 16 waypoint progress bar. The page sends the metrics as notification fields 10–11 (entries joined by U+001E, parts by U+001D); older builds ignore them. compileSdk is 37; targetSdk unchanged.

## Flight history, signing safety, AR fixes (v2026.12.7.8)

- **Flight history.** Every armed period is recorded once a second (position, height, ground/air speed, climb rate, battery V/%/A, mode, throttle, roll/pitch/heading, satellites, wind, RC health) with warnings and mode changes as events, plus 5 Hz peaks for bank, pitch, climb/sink, current and lowest voltage. The last 1/3/5/10 flights are kept (Menu → Flights); starred flights are always kept. Bench arm/disarms under 20 s that don't move are dropped. A flight cut off by the app closing is recovered and marked "cut short". Stored in localStorage (`gcs.flights` index, `gcs.flight.<id>` data); long flights are thinned so each stays ~250 KB.
- **Flight report.** Tap a flight for a full breakdown: summary tiles, "things to check" (failsafes, recording gaps, GPS under 6 sats, bank over 60°, fast sink, landing battery, voltage sag, pack resistance), track map coloured by height, flight phases and time per mode, ten synced charts plus a mode strip (drag to read every value at one moment), battery & power (mAh, Wh, sag, mAh/km, Wh/km, pack resistance from dV/dA, usable-capacity and full-pack-time estimates), speed/height/handling, GPS/link/wind (the FC's WIND estimate or ground-vs-air velocity), key moments and the event log. "Replay on map" / "Replay from here" opens the map review with a scrubber, 1–64× playback, and CSV/KML export.
- **Signing safety.** `confirm()` is replaced everywhere by an in-app dialog (`askConfirm`), so "Turn off on aircraft" always sends. Before sending a key, the Signing page reads `RSSI_TYPE`; 5 (ELRS/Crossfire/mLRS in MAVLink mode) means the RC arrives as unsigned MAVLink and would be blocked, so the app warns. For 30 s after sending a key it watches SYS_STATUS RC health and STATUSTEXT; if the radio drops, it sends the signed all-zero SETUP_SIGNING to turn signing back off. Signed frames still in flight just after turning signing off no longer re-latch the link as signed.
- **AR finder.** Phone orientation is smoothed as a rotation matrix; the aircraft's GPS fixes are averaged while it's still and extrapolated along the ground track in flight; a dashed ring shows the GPS uncertainty and a hint explains close-range limits (under ~15 m GPS error exceeds the distance). GPS_RAW_INT `eph`/`h_acc` are now parsed.
- Tests: `signsafe_test.js` (21), `ar_test.js` (10), `flights_test.js` (36) in `tools/caltest`.

## Flight aids (v2026.12.7.7)

- **Glide-range ring** (planes): a dashed circle on the map showing where the aircraft can glide
  with the motor off. Radius = (height − 15 m) × glide ratio; the centre drifts downwind by wind ×
  glide time (cruise airspeed ÷ glide ratio gives the sink rate). Green: home well inside; amber:
  near the edge; red: home out of reach. Only while armed and above 10 m. Settings → Flight.
- **Point-of-no-return warning:** compares the energy left above the aircraft's low-battery level
  (needs `BATT_CAPACITY`) with the energy to fly home against the current wind at cruise, using
  the current measured over the last minute plus a minute to land. Nothing shows until you're
  within 3 minutes of the turn-back point while flying away: then an amber "Turn back in m:ss" chip
  and a "Turn back" flag on the track appear (red "TURN BACK" once past it), and voice says "Turn
  back in 2 minutes" then "Turn back now" every 30 s. Quiet in RTL/LAND.
- **AR finder (test):** the AR map button opens the phone's back camera with a box on the aircraft,
  from home (where you're assumed to stand) to the aircraft, using the phone's compass and tilt.
  Off screen it shows an arrow and "Turn right 40°, up 15°". "Aircraft is centred — calibrate"
  fixes compass error; view angle adjustable. Without a camera it still works as a pointer.
  Native change: `Chrome` WebChromeClient (grants video capture only with the CAMERA permission),
  bridge `requestCamera()` → `window.onCameraPerm(ok)`.
- Tests: `tools/caltest/flightaids_test.js` (40 checks).

## Updates redesign (v2026.12.7.6)

- **Update ready** card on the map when a new version is found: version, the one you have, size,
  release title, three highlights from the notes' section headings, and Not now / What's new /
  Update. It only appears while disarmed, so it never interrupts a flight, and the Menu button
  gets a green dot.
- **Updates page** (Menu → the version label): installed → new version, size and release date,
  Download and install (locked while armed), automatic-check switch, Check now, Skip version,
  and the release notes rendered from markdown (headings, nested bullets, bold, code), plus
  "Full notes on GitHub".
- **Downloading:** progress ring with MB, Cancel, the steps (download, signature check, Android's
  Install screen, reopen), and the first-time "allow installs from this source" help, highlighted
  with a Try again button when Android asks for it.
- Native change: `UpdateChecker.latestJson` (the GitHub release JSON) and a cancel flag checked in
  the download loop; bridge `getUpdateInfo()`, `cancelUpdate()`, `openUrl(url)` (github.com only).
- Tests: `tools/caltest/update_test.js` (29 checks).

## System IDs for aircraft (v2026.12.7.5)

- Each aircraft profile has a **System ID** and a **Type**. A plane added by hand is matched when an
  aircraft with that ID connects (only if exactly one saved plane has that ID). The first time
  it connects with a board ID, the profile is also linked to the board, so it's still found if the
  ID changes later. A new hand-added plane gets the connected aircraft's ID if that aircraft has no
  profile yet, otherwise the next free ID.
- **Connected → System ID → Change** writes `SYSID_THISMAV` to the flight controller (1–250,
  two taps, disarmed only), waits for the aircraft to confirm, then reboots it. The app follows the
  aircraft to its new ID and drops the old entry.
- Two flight controllers answering as the same ID (different board IDs) are flagged with a warning,
  spoken too, because their telemetry gets mixed together.
- Tests: `tools/caltest/voice_profile_test.js` now 83 checks (the simulator can reboot with a new ID).

## Voice picker (v2026.12.7.4)

- Menu → Voice → **Voice: Choose** lists the phone's installed text-to-speech voices, grouped by
  language (English first, Australian English at the top), each with ▶ to preview, offline / needs
  internet and quality. Voices not downloaded yet are counted with a pointer to Android's settings.
- **Speed** (slow / normal / fast / faster) and **pitch** (lower / normal / higher).
- **Per-aircraft voice** (Aircraft → Voice): each aircraft can speak in its own voice, so with two
  up you know which one is talking. Otherwise the Voice page's choice is used.
- Native change: `Android.speakWith(text, urgent, voiceName, rate, pitch)` and
  `Android.listVoices()` → `window.onVoices(list, defaultName)` in `Voice`.
- Tests: `tools/caltest/voice_profile_test.js` now 70 checks.

## Aircraft profiles, voice callouts, battery check (v2026.12.7.3)

- **Aircraft profiles** (Menu → Aircraft): name, colour, glide ratio, default waypoint altitude,
  battery type and cells, low/critical battery levels, notes. The app asks each flight controller
  for `AUTOPILOT_VERSION` and links the profile to its board ID, so the right aircraft is picked
  automatically next time. Links that don't report a board ID: tap **Use** to pick one by hand.
  Glide check, planner default altitude, battery warnings and callouts all use the active profile.
- **Voice callouts** (Menu → Voice): flight mode, armed/disarmed, altitude every 10/20/50/100 m,
  battery (every 10 % below 50, then the aircraft's low and critical levels), waypoint reached in
  AUTO, telemetry lost/back (after 4 s), GPS lost/back, can't glide home, critical messages from the
  aircraft, and an optional status every 30 s / 1 / 2 min. Each one can be switched off.
  Native change: `Voice` class (Android TextToSpeech), bridge `Android.speak(text, urgent)`,
  manifest `<queries>` for `TTS_SERVICE` (needed on Android 11+).
- **"Battery not full?" check:** ArduPilot's battery % counts mAh used since power-up, so any pack
  starts at 100 %. On the ground (disarmed, under 1.5 A) the app estimates charge from the resting
  voltage per cell (LiPo / LiHV / Li-ion curves). Cell count: measured when the battery monitor
  reports per-cell voltages (`BATTERY_STATUS.voltages`), else the profile's setting, else learned the
  first time a full pack is seen (4.05–4.4 V/cell, where the guess is unambiguous). If it's
  15 % or more below what the aircraft says, it warns and offers **Set aircraft to N %**
  (`MAV_CMD_BATTERY_RESET`), so failsafes, the battery bar and callouts use the real figure.
- Tests: `tools/caltest/voice_profile_test.js` (56 checks).

## Mission planner (v2026.12.7.2)

Menu → Mission is now a planner, like the desktop prototype's core planning.

- **Map:** tap to add a waypoint (after the selected one, or at the end). Drag a numbered marker to
  move it. Tap a dashed **+** half-way along a leg to insert a waypoint there. Loiter radii are drawn.
  Undo / redo, fit-to-mission and a ••• menu (reverse, import, export, clear) sit bottom-left.
- **List:** tap a row to edit it: type (Waypoint, Spline, Loiter, Loiter turns, Loiter time,
  Loiter to alt, Takeoff, VTOL takeoff, Land, VTOL land, RTL), altitude (±1/±10 or typed),
  hold time / turns / radius / takeoff pitch, move up/down, insert after, delete.
  Header shows waypoints, distance and estimated time (cruise speed from the FC's parameters).
- **Aircraft:** Download loads the FC mission into the plan (asks first if you have unsent changes).
  Upload sends it with the MAVLink mission protocol (MISSION_COUNT → MISSION_REQUEST_INT →
  MISSION_ITEM_INT → MISSION_ACK; MISSION_REQUEST/MISSION_ITEM for old firmware), with retries,
  progress and the FC's reason if it refuses. Uploading while armed or uploading an empty
  mission needs a second tap. Signed when signing is on.
- **Nothing is lost:** items keep every field, so DO_/CONDITION_ commands from Mission Planner or
  QGC (speed changes, servos, jumps…) show in the list and go back up unchanged.
- **Saved plans** (Saved tab) keep the full plan on the device. Older saved missions still load.
- **Files:** import/export Mission Planner / QGC `.waypoints` (QGC WPL 110) through the Android file
  picker. Native change: new `FileIO` class, bridge methods `Android.saveFile(name, text)` and
  `Android.openFile()`, result in `window.onFileResult(mode, ok, name, text)`.
- Tests: `tools/caltest/planner_test.js` (56 checks; `fcsim.js` now accepts mission uploads).

## Updater fix (v2026.12.7.1)

The in-app updater now reads the release list (`/releases?per_page=30`) and picks the newest
non-draft, non-pre-release release that has an `.apk` attached, instead of trusting
`/releases/latest`. A release with no APK, or a mistyped tag marked "latest", no longer hides updates.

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
