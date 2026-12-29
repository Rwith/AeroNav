# AeroNav for PC

The Android app's page (`../android-gcs/app/src/main/assets/gcs.html`) in a PC window, with its own layout.

- `npm install`, then `npm start` runs it. `npm test` runs it against a simulated aircraft (Linux: `xvfb-run -a npm test`).
- `npm run dist:win` makes the Windows installer (needs `makensis`), `npm run dist:linux` the AppImage.
- `app/pc.graphs.js` log graphs (.bin) · `test/sitl.js` fences, rally points and missions against the real ArduPlane simulator · `test/sitl_servos.js`, `sitl_setup.js`, `sitl_battery.js`, `sitl_weight.js` the Setup and battery pages the same way, `sitl_motors.js` on its quadplane
- `main.js` window and files · `link.js` Wi-Fi and USB telemetry · `vid.js` network video · `app/pc.js`, `app/pc.css` the PC layout · `app/words.js`, `app/pc.words.json` phone words swapped for PC ones · `pageup.js` updates.

## Connecting
Nothing to press. Wi-Fi: listens on 14550 and says hello to every network the PC is on, so the ELRS backpack is found on its own Wi-Fi and on the home Wi-Fi. USB: every serial device is listened to, at the common speeds, until an aircraft is heard; one that talks but isn't an aircraft is let go.

## One update file for the phone and the PC
`python3 ../tools/mkupdate.py key.p12 @passwordfile AeroNav.update`, then attach `AeroNav.update` to a GitHub release tagged with the version in the page. Both apps find it, check its signature and switch when the person says so, never while armed. If the page doesn't start, the version before it comes back. Native changes (`main.js`, `link.js`, Java) still need an installer or an APK: see the top of `mkupdate.py`.
- `app/web/` is copied from the Android project by `tools/sync.js`. Change the page there, not here.
